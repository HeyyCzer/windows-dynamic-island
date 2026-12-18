# Python

A client using only the standard library (Python 3.8+). See the [API reference](README.md) for what each field does.

## Client

Save as `island.py`:

```python
import json
import os
import urllib.parse
import urllib.request

BASE_URL = f"http://127.0.0.1:{os.environ.get('DYNAMIC_ISLAND_PORT') or os.environ.get('WINDOWS_ISLAND_PORT', '5199')}"


def _call(method, path, body=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(BASE_URL + path, data=data, method=method,
                                 headers={"Content-Type": "application/json; charset=utf-8"})
    with urllib.request.urlopen(req, timeout=3) as res:
        return json.loads(res.read() or b"null")


def notify(title, subtitle=None, icon="bell", color=None, duration=5, action=None):
    """Transient notification that briefly expands the island."""
    body = {"title": title, "subtitle": subtitle, "icon": icon, "color": color, "duration": duration, "action": action}
    return _call("POST", "/notify", {k: v for k, v in body.items() if v is not None})


def activity(id, title=None, subtitle=None, icon="info", color=None, progress=None, duration=None, priority=50):
    """Create or update a live activity. Call again with the same id to update it."""
    body = {"id": id, "title": title, "subtitle": subtitle, "icon": icon, "color": color,
            "progress": progress, "duration": duration, "priority": priority}
    return _call("POST", "/activity", {k: v for k, v in body.items() if v is not None})


def remove(id):
    return _call("DELETE", f"/activity/{urllib.parse.quote(id, safe='')}")


def status():
    return _call("GET", "/status")
```

`urlopen` raises `urllib.error.HTTPError` on a `400` or `404` (for example, removing an id that doesn't exist), and `URLError` when the island isn't running.

## Usage

Progress while training a model, then a notification with the result:

```python
import time
from island import activity, notify, remove

for step in range(11):
    activity("train", title="Training model", icon="code", color="#BF5AF2", progress=step / 10)
    time.sleep(0.3)
remove("train")
notify("Training finished", subtitle="Accuracy: 98.2%", icon="check", color="#30D158")
```
