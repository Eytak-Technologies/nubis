---
"nubis": patch
"@nubisjs/core": patch
---

A bot no longer stops when Discord refuses an answer, such as one to an expired interaction. Autocomplete, clicks on components the bot no longer has, and clicks whose handler didn't answer could end the process. These errors now go to `onError`, for gateway and HTTP bots alike.
