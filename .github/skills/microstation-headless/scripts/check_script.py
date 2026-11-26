import ast
import hashlib
import json
import sys


LIMITS = {
    "maxSourceBytes": 262144,
    "maxAstNodes": 50000,
    "maxDepth": 64,
    "maxStringLiteral": 1000,
    "maxPowExponent": 64,
}
MODULES = [
    "MSPyBentley", "MSPyBentleyGeom", "MSPyECObjects", "MSPyDgnPlatform",
    "MSPyDgnView", "MSPyMstnPlatform", "math",
]
BUILTINS = {
    "range", "len", "min", "max", "abs", "round", "float", "int", "bool",
    "list", "tuple", "dict", "enumerate", "zip", "sum", "sorted", "reversed",
    "isinstance", "print",
}
MATH_CONSTANTS = {"pi", "e", "tau"}
DENIED = {
    "SendKeyin", "SendKeyinToPython", "SendCommand", "CreateNew", "DoSaveTo",
    "DoSaveAs", "ProcessChanges", "CreateDgnAttachment", "CreateRasterAttachment",
    "LoadDgnFile", "OpenDgnFile", "Export", "Print",
}
BINOPS = (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.FloorDiv, ast.Mod, ast.Pow,
          ast.LShift, ast.RShift, ast.BitOr, ast.BitXor, ast.BitAnd)
UNARYOPS = (ast.UAdd, ast.USub, ast.Not, ast.Invert)
CMPOPS = (ast.Eq, ast.NotEq, ast.Lt, ast.LtE, ast.Gt, ast.GtE,
          ast.Is, ast.IsNot, ast.In, ast.NotIn)


def public_name(name):
    return (isinstance(name, str) and name.isidentifier()
            and not name.startswith("_")
            and not name.startswith(("gi_", "cr_", "ag_", "f_", "tb_", "co_", "func_")))


def load_policy(path):
    with open(path, "rb") as stream:
        policy = json.load(stream)
    if (not isinstance(policy, dict) or policy.get("version") != "1"
            or policy.get("limits") != LIMITS or policy.get("runtimeModules") != MODULES):
        raise ValueError("Invalid policy header")
    injected = policy.get("injectedNames")
    allowed = policy.get("allowedAttributes")
    denied = policy.get("deniedAttributes")
    if not isinstance(injected, dict) or not isinstance(allowed, list) or not isinstance(denied, list):
        raise ValueError("Invalid policy lists")
    names = []
    native_names = policy.get("nativeNames", [])
    if not isinstance(native_names, list):
        raise ValueError("Invalid native names")
    names.extend(native_names)
    for module, entries in injected.items():
        if module not in MODULES or not isinstance(entries, list):
            raise ValueError("Invalid policy module")
        names.extend(entries)
    for entries in (names, allowed, denied):
        if not all(public_name(name) for name in entries) or len(set(entries)) != len(entries):
            raise ValueError("Invalid policy name")
    if (set(allowed) & set(denied) or not DENIED <= set(denied)
            or set(names) & (BUILTINS | {"model", "UOR_PER_METER"})):
        raise ValueError("Unsafe policy namespace")
    return policy


def numeric_constant(node):
    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        return node.value
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
        value = numeric_constant(node.operand)
        if value is not None:
            return -value if isinstance(node.op, ast.USub) else value
    return None


class Checker:
    def __init__(self, policy):
        self.allowed = set(policy["allowedAttributes"])
        self.denied = set(policy["deniedAttributes"])
        self.protected = BUILTINS | {"model", "UOR_PER_METER"}
        self.globals = {name: "callable" for name in BUILTINS}
        self.globals.update({"model": "value", "UOR_PER_METER": "number"})
        for name in policy.get("nativeNames", []):
            self.globals[name] = "callable"
            self.protected.add(name)
        for module, names in policy["injectedNames"].items():
            for name in names:
                self.globals[name] = "number" if module == "math" and name in MATH_CONSTANTS else "callable"
                self.protected.add(name)
        self.functions = set()
        self.violations = []

    def fail(self, rule, node, detail):
        if len(self.violations) < 50:
            self.violations.append({
                "rule": rule, "line": getattr(node, "lineno", 1), "detail": detail[:300],
            })

    def name(self, name, node):
        if not public_name(name):
            self.fail("name", node, "Private or introspection name is forbidden")
            return False
        return True

    def attribute(self, node):
        if (not public_name(node.attr) or node.attr in self.denied
                or node.attr not in self.allowed):
            self.fail("attribute", node, "Attribute is not approved: " + node.attr)

    def bind(self, node, env, kind="value"):
        if isinstance(node, ast.Name):
            self.name(node.id, node)
            if node.id in self.protected or node.id in self.functions:
                self.fail("name", node, "Cannot rebind an injected or function name")
            else:
                env[node.id] = kind
        elif isinstance(node, (ast.Tuple, ast.List)):
            for item in node.elts:
                self.bind(item, env)
        elif isinstance(node, ast.Attribute):
            self.expr(node.value, env)
            self.attribute(node)
        elif isinstance(node, ast.Subscript):
            self.expr(node, env)
        else:
            self.fail("expression", node, "Assignment target is not approved")

    def kind(self, node, env):
        if isinstance(node, ast.Constant):
            if type(node.value) in (int, float, bool):
                return "number"
            if isinstance(node.value, str):
                return "string"
        if isinstance(node, ast.Name):
            return env.get(node.id, "value")
        if isinstance(node, ast.UnaryOp):
            return self.kind(node.operand, env)
        if isinstance(node, ast.BinOp):
            left, right = self.kind(node.left, env), self.kind(node.right, env)
            if left == right == "number":
                return "number"
            if left == "string" and isinstance(node.op, (ast.Add, ast.Mult)):
                return "string"
        if (isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                and node.func.id in {"len", "abs", "round", "float", "int", "bool",
                                     "sin", "cos", "sqrt", "atan2", "hypot"}):
            return "number"
        return "value"

    def assigned_names(self, nodes):
        names = set()
        pending = list(nodes)
        while pending:
            node = pending.pop()
            if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
                names.add(node.id)
            if not isinstance(node, (ast.ListComp, ast.SetComp, ast.DictComp)):
                pending.extend(ast.iter_child_nodes(node))
        return names

    def iteration_kind(self, node):
        return ("number" if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                and node.func.id == "range" else "value")

    def operator(self, op, left, right, env, node):
        if not isinstance(op, BINOPS):
            self.fail("expression", node, "Binary operator is not approved")
        if isinstance(op, ast.Mod) and self.kind(left, env) != "number":
            self.fail("expression", node, "String or unverified percent formatting is forbidden")
        if isinstance(op, ast.Pow):
            exponent = numeric_constant(right)
            if exponent is None or not -LIMITS["maxPowExponent"] <= exponent <= LIMITS["maxPowExponent"]:
                self.fail("power", node, "Power requires a constant exponent with magnitude at most 64")

    def expr(self, node, env):
        if node is None:
            return
        if isinstance(node, ast.Constant):
            value = node.value
            if type(value) not in (int, float, bool, str, type(None)):
                self.fail("expression", node, "Literal type is not approved")
            elif isinstance(value, str) and len(value) > LIMITS["maxStringLiteral"]:
                self.fail("expression", node, "String literal exceeds 1000 characters")
            elif type(value) is float and not float("-inf") < value < float("inf"):
                self.fail("expression", node, "Non-finite float is not approved")
        elif isinstance(node, ast.Name):
            self.name(node.id, node)
            if node.id not in env:
                self.fail("name", node, "Unknown or unbound name: " + node.id)
        elif isinstance(node, ast.Attribute):
            self.expr(node.value, env)
            self.attribute(node)
        elif isinstance(node, ast.Call):
            self.expr(node.func, env)
            if isinstance(node.func, ast.Name):
                if (env.get(node.func.id) not in ("callable", "function")
                        or node.func.id not in self.protected | self.functions):
                    self.fail("call", node, "Only injected callables and script functions may be called")
            elif not isinstance(node.func, ast.Attribute):
                self.fail("call", node, "Indirect call target is forbidden")
            for arg in node.args:
                if isinstance(arg, ast.Starred):
                    self.fail("call", arg, "Starred call arguments are forbidden")
                self.expr(arg, env)
            for keyword in node.keywords:
                if keyword.arg is None or not public_name(keyword.arg):
                    self.fail("call", keyword, "Unpacked or private keyword arguments are forbidden")
                self.expr(keyword.value, env)
        elif isinstance(node, ast.BinOp):
            self.expr(node.left, env)
            self.expr(node.right, env)
            self.operator(node.op, node.left, node.right, env, node)
        elif isinstance(node, ast.UnaryOp):
            if not isinstance(node.op, UNARYOPS):
                self.fail("expression", node, "Unary operator is not approved")
            self.expr(node.operand, env)
        elif isinstance(node, ast.BoolOp):
            if not isinstance(node.op, (ast.And, ast.Or)):
                self.fail("expression", node, "Boolean operator is not approved")
            for value in node.values:
                self.expr(value, env)
        elif isinstance(node, ast.Compare):
            for op in node.ops:
                if not isinstance(op, CMPOPS):
                    self.fail("expression", node, "Comparison operator is not approved")
            for value in [node.left, *node.comparators]:
                self.expr(value, env)
        elif isinstance(node, ast.IfExp):
            for value in (node.test, node.body, node.orelse):
                self.expr(value, env)
        elif isinstance(node, ast.Subscript):
            self.expr(node.value, env)
            self.expr(node.slice, env)
            if isinstance(node.slice, ast.Constant) and isinstance(node.slice.value, str):
                if node.slice.value.startswith("_"):
                    self.fail("expression", node, "Private string subscript is forbidden")
            elif not isinstance(node.slice, ast.Slice) and self.kind(node.slice, env) != "number":
                self.fail("expression", node, "Subscript key must be numeric or a public string literal")
        elif isinstance(node, ast.Slice):
            for value in (node.lower, node.upper, node.step):
                self.expr(value, env)
        elif isinstance(node, (ast.List, ast.Tuple)):
            for value in node.elts:
                self.expr(value, env)
        elif isinstance(node, ast.Dict):
            for key, value in zip(node.keys, node.values):
                if key is None:
                    self.fail("expression", node, "Dictionary unpacking is forbidden")
                else:
                    self.expr(key, env)
                self.expr(value, env)
        elif isinstance(node, (ast.ListComp, ast.SetComp, ast.DictComp)):
            local = env.copy()
            for generator in node.generators:
                if generator.is_async:
                    self.fail("expression", generator, "Async comprehension is forbidden")
                self.expr(generator.iter, local)
                self.bind(generator.target, local, self.iteration_kind(generator.iter))
                for condition in generator.ifs:
                    self.expr(condition, local)
            if isinstance(node, ast.DictComp):
                self.expr(node.key, local)
                self.expr(node.value, local)
            else:
                self.expr(node.elt, local)
        else:
            self.fail("expression", node, "Expression is not approved: " + type(node).__name__)

    def merge(self, env, branches):
        for name in set.intersection(*(set(branch) for branch in branches)):
            kinds = {branch[name] for branch in branches}
            env[name] = kinds.pop() if len(kinds) == 1 else "value"

    def statements(self, nodes, env, in_function=False, loop=0, top=False):
        for node in nodes:
            if isinstance(node, ast.Expr):
                self.expr(node.value, env)
            elif isinstance(node, ast.Assign):
                if node.type_comment is not None:
                    self.fail("statement", node, "Type comments are forbidden")
                self.expr(node.value, env)
                for target in node.targets:
                    self.bind(target, env, self.kind(node.value, env))
            elif isinstance(node, ast.AugAssign):
                self.expr(node.target, env)
                self.expr(node.value, env)
                self.operator(node.op, node.target, node.value, env, node)
                combined = ast.BinOp(left=node.target, op=node.op, right=node.value)
                self.bind(node.target, env, self.kind(combined, env))
            elif isinstance(node, ast.If):
                self.expr(node.test, env)
                yes, no = env.copy(), env.copy()
                self.statements(node.body, yes, in_function, loop)
                self.statements(node.orelse, no, in_function, loop)
                self.merge(env, [yes, no])
            elif isinstance(node, ast.For):
                if node.type_comment is not None:
                    self.fail("statement", node, "Type comments are forbidden")
                self.expr(node.iter, env)
                body = env.copy()
                for name in self.assigned_names(node.body):
                    if name in body and name not in self.protected | self.functions:
                        body[name] = "value"
                self.bind(node.target, body, self.iteration_kind(node.iter))
                self.statements(node.body, body, in_function, loop + 1)
                otherwise = env.copy()
                self.merge(otherwise, [env.copy(), body])
                self.statements(node.orelse, otherwise, in_function, loop)
                self.merge(env, [env.copy(), body, otherwise])
            elif isinstance(node, (ast.Break, ast.Continue)):
                if not loop:
                    self.fail("statement", node, "Loop control requires a loop")
            elif isinstance(node, ast.Pass):
                pass
            elif isinstance(node, ast.Return):
                if not in_function:
                    self.fail("statement", node, "Return requires a function")
                self.expr(node.value, env)
            elif isinstance(node, ast.FunctionDef):
                if not top:
                    self.fail("statement", node, "Only top-level function definitions are approved")
                    continue
                self.name(node.name, node)
                if node.name in self.protected:
                    self.fail("name", node, "Cannot redefine an injected name")
                args = node.args
                parameters = [*args.posonlyargs, *args.args]
                if (node.decorator_list or node.returns is not None or node.type_comment is not None
                        or node.type_params or args.vararg or args.kwarg or args.kwonlyargs):
                    self.fail("statement", node, "Functions require plain positional parameters, no annotations or decorators")
                if len({parameter.arg for parameter in parameters}) != len(parameters):
                    self.fail("statement", node, "Duplicate function parameter")
                for default in args.defaults:
                    if not isinstance(default, ast.Constant):
                        self.fail("statement", default, "Function defaults must be constant literals")
                    self.expr(default, env)
                local = self.globals.copy()
                local.update({
                    name: kind if name in self.protected | self.functions else "value"
                    for name, kind in env.items()
                })
                local.update({name: "function" for name in self.functions})
                for parameter in parameters:
                    if parameter.annotation is not None or parameter.type_comment is not None:
                        self.fail("statement", parameter, "Parameter annotations are forbidden")
                    self.bind(ast.copy_location(ast.Name(id=parameter.arg), parameter), local)
                for name in self.assigned_names(node.body):
                    local.pop(name, None)
                for parameter in parameters:
                    local[parameter.arg] = "value"
                local[node.name] = "function"
                self.statements(node.body, local, True)
                env[node.name] = "function"
            else:
                self.fail("statement", node, "Statement is not approved: " + type(node).__name__)

    def check(self, tree):
        if tree.type_ignores:
            self.fail("statement", tree.type_ignores[0], "Type directives are forbidden")
        for node in tree.body:
            if isinstance(node, ast.FunctionDef):
                if node.name in self.functions:
                    self.fail("name", node, "Duplicate function definition")
                self.functions.add(node.name)
        env = self.globals.copy()
        self.statements(tree.body, env, top=True)
        return self.violations


def verdict(source, policy):
    result = {
        "approved": False,
        "policyVersion": policy["version"],
        "scriptSha256": hashlib.sha256(source).hexdigest(),
        "violations": [],
    }

    def syntax(detail, line=1):
        result["violations"].append({"rule": "syntax", "line": line, "detail": detail})
        return result

    if len(source) > LIMITS["maxSourceBytes"]:
        return syntax("Source exceeds 262144 bytes")
    try:
        text = source.decode("utf-8-sig")
        tree = ast.parse(text, mode="exec", type_comments=True, feature_version=(3, 12))
    except (SyntaxError, ValueError, UnicodeError, RecursionError) as error:
        return syntax("Source does not parse as UTF-8 Python 3.12", getattr(error, "lineno", 1) or 1)
    count = 0
    pending = [(tree, 1)]
    while pending:
        node, depth = pending.pop()
        count += 1
        if count > LIMITS["maxAstNodes"]:
            return syntax("AST exceeds 50000 nodes", getattr(node, "lineno", 1))
        if depth > LIMITS["maxDepth"]:
            return syntax("AST exceeds depth 64", getattr(node, "lineno", 1))
        pending.extend((child, depth + 1) for child in ast.iter_child_nodes(node))
    result["violations"] = Checker(policy).check(tree)
    result["approved"] = not result["violations"]
    return result


def main():
    if len(sys.argv) != 3:
        sys.stderr.write("checker-error: expected script and policy paths\n")
        return 1
    try:
        policy = load_policy(sys.argv[2])
        with open(sys.argv[1], "rb") as stream:
            source = stream.read()
        result = verdict(source, policy)
    except (OSError, ValueError, TypeError, KeyError, RecursionError, MemoryError):
        sys.stderr.write("checker-error: unable to verify script and policy\n")
        return 1
    sys.stdout.write(json.dumps(result, ensure_ascii=True, allow_nan=False, separators=(",", ":")) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())