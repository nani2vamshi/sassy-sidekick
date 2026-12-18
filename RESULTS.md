# Results: Claude Haiku 5.5 vs Claude Sonnet 5.5

Baseline task set: 12 tasks × 3 runs per model (72 calls in total). Run on 2026-12-18.

| Model | Success | Valid JSON (first try) | Retries needed | Fixed by retry | Median latency | p95 latency | Avg first token | Cost per task | Total cost |
|---|---|---|---|---|---|---|---|---|---|
| Claude Haiku 5.5 | 34/36 (94%) | 31/36 (86%) | 5 | 3/5 | 2.01 s | 4.21 s | 0.84 s | $0.00026 | $0.00945 |
| Claude Sonnet 5.5 | 36/36 (100%) | 36/36 (100%) | 0 | 0/0 | 2.53 s | 4.80 s | 0.84 s | $0.00387 | $0.1395 |

## Conclusion

**Sonnet 5.5 was more reliable. Haiku 5.5 was about 15× cheaper and had a 21% lower median latency.**

- **Reliability:** Sonnet passed 36/36 calls on the first try. Haiku passed 31/36 on the first try and 34/36 after the retry.
- **Where Haiku failed:** all five first-try failures were Roast tasks. It wrote a fourth joke, went over the 160-character limit, or left out required fields. On the other five features, Haiku passed 27/27 on the first try.
- **What the retry did:** sending the validation errors back fixed 3 of 5 failures. In the other two, Haiku returned four jokes again.
- **Speed:** Haiku's median was lower overall (2.01 s vs 2.53 s), but not on Roast (2.46 s vs 2.20 s), where five of its nine calls needed a retry. Average time to first token was the same (0.84 s).
- **Which to use:** Haiku for Decode, Debate, Judge and Summary, and Sonnet for Roast.

**Limits:** this is 3 runs of 12 tasks on one day, so small differences may be noise. It measures format, speed and cost, not how funny or accurate the replies are.

## By feature

| Feature | Claude Haiku 5.5 success | Claude Sonnet 5.5 success | Claude Haiku 5.5 median latency | Claude Sonnet 5.5 median latency |
|---|---|---|---|---|
| Roast | 7/9 | 9/9 | 2.46 s | 2.20 s |
| Decode selection | 9/9 | 9/9 | 1.42 s | 2.38 s |
| Decode page | 6/6 | 6/6 | 2.23 s | 3.42 s |
| Debate | 6/6 | 6/6 | 1.67 s | 3.10 s |
| Judge | 3/3 | 3/3 | 2.25 s | 3.52 s |
| Summary | 3/3 | 3/3 | 1.73 s | 2.45 s |

## Validation errors seen

- Haiku, roast-listicle, run 1: attempt 1: $.jokes: must have at most 3 items, got 4; attempt 1: $.jokes[2]: must have at most 160 characters, got 174; attempt 2: $.jokes: must have at most 3 items, got 4
- Haiku, roast-recipe, run 1: attempt 1: $: missing required field "target"; attempt 1: $: missing required field "burn_level"; attempt 1: $.jokes: must have at most 3 items, got 4 (fixed by retry)
- Haiku, roast-listicle, run 2: attempt 1: $.jokes: must have at most 3 items, got 4; attempt 1: $.jokes[2]: must have at most 160 characters, got 163; attempt 2: $.jokes: must have at most 3 items, got 4
- Haiku, roast-recipe, run 2: attempt 1: $: missing required field "target"; attempt 1: $: missing required field "burn_level" (fixed by retry)
- Haiku, roast-listicle, run 3: attempt 1: $: missing required field "target"; attempt 1: $: missing required field "burn_level"; attempt 1: $.jokes[2]: must have at most 160 characters, got 172 (fixed by retry)

## How to read this

- **Success**: the final reply is valid JSON that matches the task's schema and passes its extra checks (Decode returns every paragraph once; the judge's winner agrees with its scores), allowing one retry.
- **Valid JSON (first try)**: the first reply parsed as JSON, matched the schema and passed the task's extra checks, with no retry.
- **Retries needed / Fixed by retry**: when validation fails, the extension retries once and sends the validation errors back to the model.
- **Latency**: wall-clock time for the whole call, including any retry, streamed. **First token** is when the first text arrived.
- **Cost**: input and output tokens reported by the API × list price (Haiku 5.5: $0.10 / $0.50, Sonnet 5.5: $2 / $10 per million tokens). Output tokens include thinking. Both models run with effort `low`.
