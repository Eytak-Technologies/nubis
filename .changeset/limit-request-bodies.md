---
"nubis": patch
---

`toNodeListener` and `nubis start` over HTTP answer 413 to request bodies over 1 MiB instead of reading them into memory. Set another limit with `toNodeListener(handler, { maxBodyBytes })`.
