---
cssclasses: ["kp-pocket"]
---
```dataviewjs
// Pocket loads its own code straight from disk on every open (Dataview's dv.view kept running an old copy on iOS)
const A = dv.app.vault.adapter, dir = "_meta/pocket";
const st = document.createElement("style"); st.textContent = await A.read(`${dir}/view.css`); dv.container.appendChild(st);
await new (Object.getPrototypeOf(async function () {}).constructor)("dv", "input", await A.read(`${dir}/view.js`))(dv, undefined);
```
