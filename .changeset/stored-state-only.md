---
"@nubisjs/core": patch
"nubis": patch
---

A component with a `store` treats state written into the `custom_id` as stale instead of trusting it. Components sent before you added a `store` go stale too.
