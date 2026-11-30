# Mini Games upstream

All six games come from [NnopponS/100-games](https://github.com/NnopponS/100-games/tree/96857ba2d7d3fde6a3cc51e5e34ec808bb920165),
commit `96857ba2d7d3fde6a3cc51e5e34ec808bb920165`. Source and the original canvas art and synthesized audio
in these files are covered by the included MIT license. These ports have no external images or sound files.

| Island game | Upstream source |
| --- | --- |
| Endless Runner | `42-endless-runner/index.html` |
| Helicopter | `18-helicopter/index.html` |
| Gravity Flip | `67-gravity-flip/index.html` |
| Snake | `02-snake/index.html` |
| Pong | `04-pong/index.html` |
| Rocket Escape | `82-rocket-escape/index.html` |

The ports remove the arcade website's shared navigation, mission and styling scripts. They add sizing rules,
small lifecycle hooks and a restricted document policy for the Island frame. The game source still owns its own
simulation, artwork, collision detection and sounds. The Island host controls play time, focus and best scores.
