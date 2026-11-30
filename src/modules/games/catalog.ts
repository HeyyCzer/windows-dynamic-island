export type GameId = "dino" | "flappy" | "geometry" | "snake" | "pong" | "space";

export const GAME_LIST: { id: GameId; title: string; hint: string; color: string }[] = [
	{ id: "dino", title: "Endless Runner", hint: "Space / ↑ to jump · ↓ to duck", color: "#d8d4cd" },
	{ id: "flappy", title: "Helicopter", hint: "Hold Space or the mouse button to climb", color: "#78caff" },
	{ id: "geometry", title: "Gravity Flip", hint: "Space / ↑ to flip gravity", color: "#a99bff" },
	{ id: "snake", title: "Snake", hint: "Arrow keys / WASD", color: "#91d8a6" },
	{ id: "pong", title: "Pong", hint: "W / S · local two player: ↑ / ↓", color: "#ffcf70" },
	{ id: "space", title: "Rocket Escape", hint: "Space to thrust · A / D to steer", color: "#82c8ff" },
];
