import dino from "../../../../plugins/vendor/mini-games/dino.html?raw";
import flappy from "../../../../plugins/vendor/mini-games/flappy.html?raw";
import geometry from "../../../../plugins/vendor/mini-games/geometry.html?raw";
import license from "../../../../plugins/vendor/mini-games/LICENSE.txt?raw";
import pong from "../../../../plugins/vendor/mini-games/pong.html?raw";
import snake from "../../../../plugins/vendor/mini-games/snake.html?raw";
import space from "../../../../plugins/vendor/mini-games/space.html?raw";
import type { GameId } from "../../../modules/games/catalog";
import bridge from "./ports/bridge.js?raw";

const games: Record<GameId, { html: string; bestKey: string }> = {
	dino: { html: dino, bestKey: "er_best" },
	flappy: { html: flappy, bestKey: "heli_best" },
	geometry: { html: geometry, bestKey: "gfr_best" },
	snake: { html: snake, bestKey: "snake_best" },
	pong: { html: pong, bestKey: "" },
	space: { html: space, bestKey: "rocketEscape.best" },
};

export function gameDocument(id: GameId, best: number, wallWrap: boolean) {
	const { html, bestKey } = games[id];
	const savedScore = id === "snake" && wallWrap ? "snake_best_wrap" : bestKey;
	return html.replace(
		"<!-- ISLAND_GAME_BRIDGE -->",
		() =>
			`<!--\n${license}\n-->\n<script>window.islandGameSeed=${JSON.stringify({
				best: Number.isFinite(best) ? best : 0,
				bestKey: savedScore,
			})};\n${bridge}</script>`,
	);
}
