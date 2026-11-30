import { describe, expect, it } from "bun:test";
import { createWorld, GAME_LIST, handleKey, pauseWorld, startWorld, stepWorld } from "./engine";

describe("Mini Games engine", () => {
	it("provides six runnable games with independent fresh state", () => {
		expect(GAME_LIST.map((game) => game.id)).toEqual(["dino", "flappy", "geometry", "snake", "pong", "space"]);
		for (const game of GAME_LIST) {
			const world = startWorld(createWorld(game.id));
			stepWorld(world, 0.05, 640, 120);
			expect(world.status).toBe("running");
			expect(Number.isFinite(world.score)).toBe(true);
		}
	});

	it("responds to jump, flight and snake controls", () => {
		const dino = createWorld("dino");
		handleKey(dino, " ");
		expect(dino.velocity).toBeLessThan(0);
		const bird = createWorld("flappy");
		handleKey(bird, " ");
		expect(bird.velocity).toBeLessThan(0);
		const snake = createWorld("snake");
		handleKey(snake, "ArrowUp");
		startWorld(snake);
		snake.snakeAccumulator = 1;
		stepWorld(snake, 0.01, 640, 120);
		expect(snake.snake[0]).toEqual({ x: 8, y: 4 });
	});

	it("pauses without advancing and supports the snake wall-wrap option", () => {
		const world = startWorld(createWorld("snake"));
		pauseWorld(world);
		const before = world.elapsed;
		stepWorld(world, 0.05, 640, 120);
		expect(world.elapsed).toBe(before);
		world.status = "running";
		world.snake = [
			{ x: 31, y: 5 },
			{ x: 30, y: 5 },
		];
		world.direction = { x: 1, y: 0 };
		world.nextDirection = { x: 1, y: 0 };
		world.snakeAccumulator = 1;
		stepWorld(world, 0.01, 640, 120, false, true);
		expect(world.status).toBe("running");
		expect(world.snake[0].x).toBe(0);
	});

	it("moves both pong paddles in local two-player mode", () => {
		const world = createWorld("pong");
		const right = world.paddles[1];
		handleKey(world, "ArrowUp", true);
		expect(world.paddles[1]).toBeLessThan(right);
	});
});
