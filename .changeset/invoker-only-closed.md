---
"@nubisjs/core": minor
"nubis": minor
---

`invokerOnly` denies everyone on a message that no command sent, such as one posted with `api.channels.createMessage`. It used to let everyone through there. If you rely on that, use `hasPermission`, `hasRole` or your own guard on those components instead.
