export type GameId = "dino" | "flappy" | "geometry" | "snake" | "pong" | "space";

export const GAME_LIST: { id: GameId; title: string; hint: string; color: string }[] = [
	{ id: "dino", title: "Dino Run", hint: "Space / ↑ to jump · ↓ to duck", color: "#d8d4cd" },
	{ id: "flappy", title: "Flappy Bird", hint: "Space / click to fly", color: "#78caff" },
	{ id: "geometry", title: "Geometry Run", hint: "Space / ↑ to jump", color: "#a99bff" },
	{ id: "snake", title: "Snake", hint: "Arrow keys / WASD", color: "#91d8a6" },
	{ id: "pong", title: "Pong", hint: "W / S · local two player: ↑ / ↓", color: "#ffcf70" },
	{ id: "space", title: "Space Dodge", hint: "↑ / ↓ or W / S to move", color: "#82c8ff" },
];
