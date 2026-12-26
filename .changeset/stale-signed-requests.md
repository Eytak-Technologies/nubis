---
"nubis": patch
---

`createInteractionHandler` refuses signed requests whose timestamp is over five minutes from the server's clock, so an old request can't be sent again.
