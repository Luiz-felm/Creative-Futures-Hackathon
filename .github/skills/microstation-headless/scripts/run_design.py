import builtins
import hashlib
import importlib
import json
import math
import os
import re
import sys
import types


ATTEMPT_DIR = os.path.normcase(os.path.dirname(os.path.realpath(os.path.abspath(__file__))))
RUNTIME_MODULES = (
    "MSPyBentley", "MSPyBentleyGeom", "MSPyECObjects",
    "MSPyDgnPlatform", "MSPyDgnView", "MSPyMstnPlatform", "math",
)
MATH_NAMES = (
    "pi", "e", "tau", "sin", "cos", "tan", "asin", "acos", "atan",
    "atan2", "sqrt", "hypot", "radians", "degrees", "floor", "ceil",
    "fabs", "copysign",
)
BUILTIN_NAMES = (
    "range", "len", "min", "max", "abs", "round", "float", "int",
    "bool", "list", "tuple", "dict", "enumerate", "zip", "sum",
    "sorted", "reversed", "isinstance",
)
ABSOLUTE_PATH = re.compile(r"(?:[A-Za-z]:[\\/]|\\\\|/)[^\r\n'\"<>|]*")
FORBIDDEN_NAME = re.compile(r"^(?:_|(?:gi|cr|ag|f|tb|co|func)_)")
FILE_MUTATIONS = {
    "os.remove", "os.rename", "os.mkdir", "os.rmdir", "os.link",
    "os.symlink", "os.truncate", "os.chmod", "os.unlink", "os.replace",
    "remove", "rename", "mkdir", "rmdir", "link", "symlink", "truncate", "chmod",
}


def canonical(path):
    return os.path.normcase(os.path.realpath(os.path.abspath(path)))


def inside_attempt(path):
    if not isinstance(path, (str, bytes, os.PathLike)):
        return False
    try:
        return os.path.commonpath((canonical(os.fsdecode(path)), ATTEMPT_DIR)) == ATTEMPT_DIR
    except (ValueError, OSError):
        return False


def redact(text):
    def replace(match):
        value = match.group()
        return value if inside_attempt(value) else "<path>"

    return ABSOLUTE_PATH.sub(replace, text)


def bounded(text, limit):
    return text.encode("utf-8", errors="replace")[:limit].decode("utf-8", errors="ignore")


def diagnostic(error):
    lines = []
    traceback = error.__traceback__
    while traceback is not None:
        name = traceback.tb_frame.f_code.co_filename
        name = name if inside_attempt(name) else "<path>"
        lines.append('  File "{}", line {}, in {}'.format(
            name, traceback.tb_lineno, traceback.tb_frame.f_code.co_name))
        traceback = traceback.tb_next
    summary = bounded(redact("{}: {}".format(type(error).__name__, error)), 2048)
    return bounded(summary + "\nTraceback (most recent call last):\n"
                   + redact("\n".join(lines[-20:])), 4096)


class AuditBlocked(BaseException):
    pass


class AuditGuard:
    def __init__(self, source, script_path, runtime_modules, result_temp, result_path):
        self.source = source
        self.script_path = script_path
        self.runtime_modules = frozenset(runtime_modules)
        self.loaded_modules = frozenset(sys.modules)
        self.compile_pending = True
        self.exec_pending = True
        self.code = None
        self.blocked = None
        self.result_temp = result_temp
        self.result_path = result_path
        self.publishing = False

    def reject(self, event, args):
        if self.blocked is None:
            self.blocked = {"event": event, "detail": redact(repr(args))[:500]}
        raise AuditBlocked(event)

    def __call__(self, event, args):
        if event == "compile":
            if (self.compile_pending and len(args) == 2
                    and args[0] == self.source and args[1] == self.script_path):
                self.compile_pending = False
                return
            self.reject(event, args)
        elif event == "exec":
            if (not self.compile_pending and self.exec_pending
                    and len(args) == 1 and args[0] is self.code):
                self.exec_pending = False
                return
            self.reject(event, args)
        elif event == "open":
            if not args or not inside_attempt(args[0]):
                self.reject(event, args)
        elif event in FILE_MUTATIONS:
            if (event == "os.rename" and self.publishing and len(args) >= 2
                    and args[0] == self.result_temp and args[1] == self.result_path):
                return
            self.reject(event, args)
        elif (event.startswith(("shutil.", "socket.", "http.client.", "ctypes.", "winreg.",
                                "os.exec", "os.spawn", "os.posix_spawn", "os.startfile"))
              or event in ("os.system", "subprocess.Popen", "_winapi.CreateProcess",
                           "urllib.Request", "sys.addaudithook")):
            self.reject(event, args)
        elif event == "import":
            if (not args or (args[0] not in self.runtime_modules
                             and args[0] not in self.loaded_modules)):
                self.reject(event, args)

    def publish(self):
        self.publishing = True
        try:
            os.replace(self.result_temp, self.result_path)
        finally:
            self.publishing = False


class PrintCapture:
    def __init__(self):
        self.data = bytearray()

    def append(self, text):
        remaining = 65536 - len(self.data)
        if remaining > 0:
            self.data.extend(text[:remaining].encode("utf-8", errors="replace")[:remaining])

    def __call__(self, *values, sep=" ", end="\n", file=None, flush=False):
        if file is not None:
            raise ValueError("print accepts no file")
        sep = " " if sep is None else sep
        end = "\n" if end is None else end
        if not isinstance(sep, str) or not isinstance(end, str):
            raise TypeError("print separator and end must be strings")
        for index, value in enumerate(values):
            if index:
                self.append(sep)
            self.append(str(value))
        self.append(end)


def namespace_from_policy(policy, capture):
    if not isinstance(policy, dict):
        raise RuntimeError("policy mismatch: expected an object")
    modules = policy.get("runtimeModules")
    names = policy.get("injectedNames")
    limits = policy.get("limits")
    if (not isinstance(policy.get("version"), str) or not policy["version"]
            or not isinstance(modules, list)
            or any(not isinstance(name, str) for name in modules)
            or tuple(modules) != RUNTIME_MODULES
            or not isinstance(names, dict) or not isinstance(limits, dict)
            or type(limits.get("maxSourceBytes")) is not int
            or not 0 < limits["maxSourceBytes"] <= 262144):
        raise RuntimeError("policy mismatch: invalid runtime modules, names or source limit")
    loaded = {name: importlib.import_module(name) for name in modules}
    safe = {name: getattr(builtins, name) for name in BUILTIN_NAMES}
    safe.update({"print": capture, "True": True, "False": False, "None": None})
    injected = {name: getattr(math, name) for name in MATH_NAMES}
    reserved = set(safe) | set(injected) | {"model", "UOR_PER_METER", "__builtins__"}
    for module_name, entries in names.items():
        if module_name not in loaded or not isinstance(entries, list):
            raise RuntimeError("policy mismatch: unknown injected module")
        for name in entries:
            if not isinstance(name, str) or not name.isidentifier() or FORBIDDEN_NAME.match(name):
                raise RuntimeError("policy mismatch: invalid injected name")
            if module_name == "math" and name in MATH_NAMES:
                continue
            if name in reserved:
                raise RuntimeError("policy mismatch: duplicate injected name")
            try:
                value = getattr(loaded[module_name], name)
            except AttributeError as error:
                raise RuntimeError("policy mismatch: missing {}.{}".format(module_name, name)) from error
            if isinstance(value, types.ModuleType):
                raise RuntimeError("policy mismatch: injected modules are forbidden")
            injected[name] = value
            reserved.add(name)
    for name in policy.get("nativeNames", []):
        if not isinstance(name, str) or not name.isidentifier() or FORBIDDEN_NAME.match(name) or name in reserved:
            raise RuntimeError("policy mismatch: invalid native name")
        candidates = [getattr(module, name) for module in loaded.values() if hasattr(module, name)]
        if not candidates or isinstance(candidates[0], types.ModuleType):
            raise RuntimeError("policy mismatch: missing native API " + name)
        injected[name] = candidates[0]
        reserved.add(name)
    return loaded, {"__builtins__": safe, **injected}


def write_result(result, stream, temp_path, result_path, guard=None):
    stream.write(json.dumps(result, ensure_ascii=True, allow_nan=False).encode("utf-8"))
    stream.flush()
    os.fsync(stream.fileno())
    stream.close()
    if guard is None:
        os.replace(temp_path, result_path)
    else:
        guard.publish()


def main():
    result_path = os.path.join(ATTEMPT_DIR, "result.json")
    temp_path = result_path + ".tmp"
    capture = PrintCapture()
    guard = None
    abandon_changes = None
    result_stream = None
    print_stream = None
    try:
        script_path = os.path.join(ATTEMPT_DIR, "design_script.py")
        digest = hashlib.sha256()
        source = bytearray()
        with open(script_path, "rb") as stream:
            while chunk := stream.read(65536):
                digest.update(chunk)
                source.extend(chunk[:262145 - len(source)])
        source = bytes(source)
        with open(os.path.join(ATTEMPT_DIR, "approved.sha256"), encoding="ascii") as stream:
            approved = stream.read(1024).strip()
        if (re.fullmatch(r"[0-9a-f]{64}", approved) is None
                or digest.hexdigest() != approved):
            result = {"ok": False, "error": "hash-mismatch"}
        else:
            with open(os.path.join(ATTEMPT_DIR, "policy.json"), encoding="utf-8") as stream:
                policy = json.load(stream)
            loaded, namespace = namespace_from_policy(policy, capture)
            if len(source) > policy["limits"]["maxSourceBytes"]:
                raise RuntimeError("policy mismatch: source exceeds approved limit")
            session = loaded["MSPyMstnPlatform"].ISessionMgr
            model_ref = session.ActiveDgnModelRef
            dgn_file = session.GetActiveDgnFile()
            model = model_ref.GetDgnModel()
            if model.GetModelId() != dgn_file.GetDefaultModelId():
                return
            if not model_ref.Is3d():
                raise RuntimeError("active default model must be 3D")
            uor = float(model.GetModelInfo().GetUorPerMeter())
            if not math.isfinite(uor) or uor <= 0:
                raise RuntimeError("invalid UOR per metre")
            namespace.update({"model": model_ref, "UOR_PER_METER": uor})
            save_reason = loaded["MSPyDgnPlatform"].DgnSaveReason.eUserInitiated
            save = dgn_file.ProcessChanges
            abandon_changes = dgn_file.SetAbandonChangesFlag
            count_elements = model.GetGraphicElements
            result_stream = open(temp_path, "wb")
            print_stream = open(os.path.join(ATTEMPT_DIR, "print.txt"), "wb")
            guard = AuditGuard(source, script_path, policy["runtimeModules"], temp_path, result_path)
            sys.addaudithook(guard)
            before = sum(1 for element in count_elements())
            guard.code = compile(source, script_path, "exec", dont_inherit=True)
            exec(guard.code, namespace)
            if guard.blocked is not None:
                raise AuditBlocked(guard.blocked["event"])
            after = sum(1 for element in count_elements())
            if guard.blocked is not None:
                raise AuditBlocked(guard.blocked["event"])
            status = save(save_reason)
            if status is None or (not status if isinstance(status, bool) else int(status) != 0):
                raise RuntimeError("ProcessChanges failed: {!r}".format(status))
            result = {"ok": True, "elementsAdded": after - before, "uorPerMeter": uor}
    except BaseException as error:
        if abandon_changes is not None:
            abandon_changes()
        if guard is not None and guard.blocked is not None:
            result = {"ok": False, "blocked": guard.blocked}
        else:
            result = {"ok": False, "error": diagnostic(error)}
    finally:
        if print_stream is not None:
            print_stream.write(bytes(capture.data).decode("utf-8", errors="ignore").encode("utf-8"))
            print_stream.close()
    if result_stream is None:
        result_stream = open(temp_path, "wb")
    write_result(result, result_stream, temp_path, result_path, guard)


main()