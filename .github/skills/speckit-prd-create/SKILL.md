---
name: speckit-prd-create
description: "Create a product requirements document from a plain-text app idea and add a Mermaid diagram of the main user journey. Use when a participant wants to start Spec Kit but has no PRD, Miro board, or export to import. Ask focused questions, save PRD.md, and guide the participant to the next Spec Kit step. Use speckit-prd-intake to import existing requirements."
---

# Create a PRD from text

Turn a short app idea from chat into the repository's root `PRD.md`. No Miro board, attachment, or Mermaid knowledge is needed.

Before drafting or proposing defaults, [load the domain skills that match the idea](../../copilot-instructions.md#use-domain-skills-before-asking-for-clarification). Use their documented capabilities to explain options, not as substitutes for the participant's decisions.

## Draft and confirm the requirements

1. Extract the intended user, their problem, the main action they need to take, and the outcome that would make the hackathon demo successful. Use what the participant already said. If the idea is missing or incomplete, mark gaps as `Not yet known`; don't invent product decisions.
2. Save `PRD.md` as `Draft` before asking questions. Use the existing [PRD format and confirmation rules](../speckit-prd-intake/SKILL.md#always-save-the-prd), including stable requirement IDs, testable acceptance criteria, MVP scope, and deferred ideas. Cite the participant's description and answers as sources. If `PRD.md` already exists, read it first and preserve confirmed decisions and IDs; don't overwrite a confirmed baseline with a new idea without approval.
3. Ask a short batch of questions about missing decisions that affect the MVP. Update the same file with the answers, and mark it `Ready` only after the participant confirms the scope and no MVP blockers remain.

## Add a Mermaid user journey

Put a fenced `mermaid` diagram under `## MVP user journey` in `PRD.md`. Use a simple `flowchart TD` showing where the user starts, what they do, and the result they see. Add decisions or alternate paths only if they are in scope. For a sparse draft, label unknown steps instead of inventing them.

```mermaid
flowchart TD
    start["User starts the workflow"] --> action["User takes the main action"]
    action --> result["User sees the expected result"]
```

Replace the example labels with the participant's workflow before handoff. Keep the diagram in sync when the requirements change. The diagram summarizes the flow; the written requirements and acceptance criteria remain authoritative.

## Hand off to Spec Kit

Link to `PRD.md`, report whether it is `Draft` or `Ready`, and recommend one next step using the [Spec Kit handoff rules](../speckit-prd-intake/SKILL.md#recommend-the-next-spec-kit-step). For a draft, ask for the next missing decision or confirmation. Once ready, recommend `/speckit-constitution` if the project still needs a constitution, or `/speckit-specify` for the first MVP slice if it already has one. Do not start implementation.
