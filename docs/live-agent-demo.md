# Live Agent demonstration

Suggested question: `2019년 3월 11일 첫 출근 때 나는 무엇을 느꼈고 무엇을 바꾸고 싶어 했어?`

This question is grounded in the existing WorkFlowy March 2019 corpus, but the demonstration must call the actual `@autorag/librarian` CLI Agent, not a prepared answer. The first unscoped actual attempt took 106 seconds and returned text but zero structured citations; that is not accepted as a successful evidence demonstration.

The adapter now narrows an explicitly named single historical year/month to its canonical WorkFlowy monthly file when that file exists and the source/year selection permits it. Broad questions and cross-year comparisons do not get silently narrowed. Search still runs through the Agent's real tool loop, and citations still must come from its measured evidence chunks. No synthetic citations are inserted.

The CLI's `--fast-thinking off --final-thinking off` flags are retained. A diagnostic found that Pi-AI can explicitly send Qwen `enable_thinking:false` with `compat.thinkingFormat:'qwen'` plus `reasoning:true`; a no-network payload capture verified this. However, this installed AutoRAG version rejects `model.compat` in its configuration schema. That attempted config was reverted; do not claim it is active. A future upstream integration can expose that capability properly.

Set `MYSELVES_AGENT_AUDIT=1` for local verification only to preserve raw CLI output and Agent memory under ignored `.data/autorag/audit-*.json`. These private artifacts contain original evidence and must never enter Git or a public diagnostic response.
