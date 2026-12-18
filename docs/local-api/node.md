# Node

A client for Node 18+ using the built-in `fetch`, no dependencies. Also works in Bun and Deno. See the [API reference](README.md) for what each field does.

## Client

Save as `island.mjs`:

```js
const BASE_URL = `http://127.0.0.1:${process.env.DYNAMIC_ISLAND_PORT ?? process.env.WINDOWS_ISLAND_PORT ?? 5199}`;

async function call(method, path, body) {
  const res = await fetch(BASE_URL + path, {
    method,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

/** Transient notification: { title, subtitle?, icon?, color?, duration?, action? } */
export const notify = (n) => call("POST", "/notify", n);

/** Create/update a live activity: { id, title?, subtitle?, icon?, color?, progress?, duration?, priority? } */
export const activity = (a) => call("POST", "/activity", a);

export const remove = (id) => call("DELETE", `/activity/${encodeURIComponent(id)}`);

export const status = () => call("GET", "/status");
```

Errors (`400`, `404`) come back as `{ error: "..." }` instead of throwing. `fetch` throws when the island isn't running.

## Usage

```js
import { activity, notify, remove } from "./island.mjs";

await notify({ title: "Deploy ok", icon: "check", color: "#30D158" });

for (let i = 0; i <= 10; i++) {
  await activity({ id: "upload", title: "Uploading", icon: "upload", progress: i / 10 });
  await new Promise((r) => setTimeout(r, 300));
}
await remove("upload");
```

### From the command line

A one-liner for npm scripts or CI steps, without saving the client:

```sh
node -e "fetch('http://127.0.0.1:5199/notify',{method:'POST',body:JSON.stringify({title:process.argv[1],icon:'code'})})" "Tests passed"
```
