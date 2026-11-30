export type GameId = "dino" | "flappy" | "geometry" | "snake" | "pong" | "space";
export type GameStatus = "ready" | "running" | "paused" | "over";
type Obstacle = { x: number; y: number; w: number; h: number; passed?: boolean };
export type World = {
	id: GameId;
	status: GameStatus;
	score: number;
	best: number;
	elapsed: number;
	playerY: number;
	velocity: number;
	objects: Obstacle[];
	snake: { x: number; y: number }[];
	direction: { x: number; y: number };
	nextDirection: { x: number; y: number };
	ball: { x: number; y: number; vx: number; vy: number };
	paddles: number[];
	seed: number;
	snakeAccumulator: number;
	ducking: boolean;
};

export const GAME_LIST: { id: GameId; title: string; hint: string; color: string }[] = [
	{ id: "dino", title: "Dino Run", hint: "Space / ↑ to jump · ↓ to duck", color: "#d8d4cd" },
	{ id: "flappy", title: "Flappy Bird", hint: "Space / click to fly", color: "#78caff" },
	{ id: "geometry", title: "Geometry Run", hint: "Space / ↑ to jump", color: "#a99bff" },
	{ id: "snake", title: "Snake", hint: "Arrow keys / WASD", color: "#91d8a6" },
	{ id: "pong", title: "Pong", hint: "W / S · local two player: ↑ / ↓", color: "#ffcf70" },
	{ id: "space", title: "Space Dodge", hint: "↑ / ↓ or W / S to move", color: "#82c8ff" },
];

export function createWorld(id: GameId, best = 0): World {
	return {
		id,
		status: "ready",
		score: 0,
		best,
		elapsed: 0,
		playerY: 0,
		velocity: 0,
		objects: [],
		snake: [
			{ x: 8, y: 5 },
			{ x: 7, y: 5 },
			{ x: 6, y: 5 },
		],
		direction: { x: 1, y: 0 },
		nextDirection: { x: 1, y: 0 },
		ball: { x: 0.5, y: 0.5, vx: 0.48, vy: 0.22 },
		paddles: [0.5, 0.5],
		seed: 47,
		snakeAccumulator: 0,
		ducking: false,
	};
}

function random(world: World) {
	world.seed = (world.seed * 16807) % 2147483647;
	return (world.seed - 1) / 2147483646;
}

export function startWorld(world: World) {
	world.status = "running";
	return world;
}

export function pauseWorld(world: World) {
	if (world.status === "running") world.status = "paused";
	return world;
}

export function handleKey(world: World, key: string, twoPlayer = false) {
	const k = key.toLowerCase();
	if (world.id === "pong" && twoPlayer && k === "arrowup") world.paddles[1] = Math.max(0.1, world.paddles[1] - 0.12);
	else if (world.id === "pong" && twoPlayer && k === "arrowdown")
		world.paddles[1] = Math.min(0.9, world.paddles[1] + 0.12);
	else if ([" ", "arrowup", "w"].includes(k)) {
		if (world.id === "dino" || world.id === "geometry") {
			if (world.playerY >= 0) world.velocity = -460;
		} else if (world.id === "flappy") world.velocity = -290;
		else if (world.id === "pong" && k === "w") world.paddles[0] = Math.max(0.1, world.paddles[0] - 0.12);
		else if (world.id === "space") world.playerY = Math.max(0.12, world.playerY - 0.1);
	}
	if (["arrowdown", "s"].includes(k)) {
		if (world.id === "dino") world.ducking = true;
		else if (world.id === "snake") world.nextDirection = { x: 0, y: 1 };
		else if (world.id === "pong" && k === "s") world.paddles[0] = Math.min(0.9, world.paddles[0] + 0.12);
		else if (world.id === "space") world.playerY = Math.min(0.88, world.playerY + 0.1);
	}
	if (k === "arrowleft" && world.id === "snake") world.nextDirection = { x: -1, y: 0 };
	if (k === "arrowright" && world.id === "snake") world.nextDirection = { x: 1, y: 0 };
	if (k === "arrowup" && world.id === "snake") world.nextDirection = { x: 0, y: -1 };
	if (k === "arrowdown" && world.id === "dino") world.playerY = -1;
}

export function releaseKey(world: World, key: string) {
	if (world.id === "dino" && ["arrowdown", "s"].includes(key.toLowerCase())) world.ducking = false;
}

export function stepWorld(
	world: World,
	dt: number,
	width: number,
	height: number,
	twoPlayer = false,
	wallWrap = false,
) {
	if (world.status !== "running" || width <= 0 || height <= 0) return;
	const d = Math.min(dt, 0.05);
	world.elapsed += d;
	if (world.id === "dino" || world.id === "geometry") {
		const ground = height * 0.76;
		world.playerY += world.velocity * d;
		world.velocity += 1100 * d;
		if (world.playerY > 0) {
			world.playerY = 0;
			world.velocity = 0;
		}
		const speed = Math.min(520, 230 + world.elapsed * 9);
		if (!world.objects.length || (world.objects.at(-1)?.x ?? 0) < width - 150 - random(world) * 90) {
			const flying = world.id === "dino" && random(world) > 0.72;
			world.objects.push({
				x: width + 20,
				y: ground - (flying ? 38 : 24),
				w: world.id === "dino" ? 14 : 20,
				h: flying ? 12 : world.id === "dino" ? 24 : 20,
			});
		}
		for (const o of world.objects) o.x -= speed * d;
		world.objects = world.objects.filter((o) => o.x + o.w > 0);
		const playerHeight = world.id === "dino" && world.ducking ? 12 : 24;
		const playerTop = ground - playerHeight + world.playerY;
		if (
			world.objects.some((o) => o.x < 48 && o.x + o.w > 18 && playerTop < o.y + o.h && playerTop + playerHeight > o.y)
		)
			world.status = "over";
		world.score = Math.floor(world.elapsed * 10);
	}
	if (world.id === "flappy") {
		world.velocity += 620 * d;
		world.playerY += world.velocity * d;
		if (!world.objects.length || (world.objects.at(-1)?.x ?? 0) < width - 190)
			world.objects.push({ x: width + 10, y: 0.28 + random(world) * 0.35, w: 34, h: 0.22, passed: false });
		for (const o of world.objects) o.x -= 170 * d;
		const birdX = width * 0.25,
			birdY = height * 0.5 + world.playerY;
		for (const o of world.objects) {
			const gapTop = o.y * height;
			if (!o.passed && o.x + o.w < birdX) {
				o.passed = true;
				world.score += 1;
			}
			if (birdX + 10 > o.x && birdX - 10 < o.x + o.w && (birdY - 8 < gapTop || birdY + 8 > gapTop + o.h * height))
				world.status = "over";
		}
		world.objects = world.objects.filter((o) => o.x + o.w > 0);
		if (world.playerY > height * 0.45 || world.playerY < -height * 0.48) world.status = "over";
	}
	if (world.id === "snake") {
		world.snakeAccumulator += d * (8 + Math.min(9, world.score / 2));
		if (world.snakeAccumulator >= 1) {
			world.snakeAccumulator -= 1;
			if (world.nextDirection.x !== -world.direction.x || world.nextDirection.y !== -world.direction.y)
				world.direction = world.nextDirection;
			const head = { x: world.snake[0].x + world.direction.x, y: world.snake[0].y + world.direction.y };
			if (wallWrap) {
				head.x = (head.x + 32) % 32;
				head.y = (head.y + 12) % 12;
			}
			if (
				(!wallWrap && (head.x < 0 || head.x >= 32 || head.y < 0 || head.y >= 12)) ||
				world.snake.some((p) => p.x === head.x && p.y === head.y)
			) {
				world.status = "over";
				return;
			}
			world.snake.unshift(head);
			const food = world.objects[0];
			if (!food || (food.x === head.x && food.y === head.y)) {
				world.score += 1;
				world.objects = [{ x: Math.floor(random(world) * 30) + 1, y: Math.floor(random(world) * 10) + 1, w: 1, h: 1 }];
			} else world.snake.pop();
		}
	}
	if (world.id === "pong") {
		const b = world.ball;
		b.x += b.vx * d;
		b.y += b.vy * d;
		if (b.y < 0.04 || b.y > 0.96) b.vy *= -1;
		world.paddles[1] += Math.sign(b.y - world.paddles[1]) * Math.min(0.36 * d, Math.abs(b.y - world.paddles[1]));
		if (twoPlayer) world.paddles[1] = Math.min(0.9, Math.max(0.1, world.paddles[1]));
		if (b.x < 0.08 && Math.abs(b.y - world.paddles[0]) < 0.16) b.vx = Math.abs(b.vx) * 1.025;
		if (b.x > 0.92 && Math.abs(b.y - world.paddles[1]) < 0.16) b.vx = -Math.abs(b.vx) * 1.025;
		if (b.x < 0 || b.x > 1) {
			world.score += 1;
			world.ball = { x: 0.5, y: 0.5, vx: b.x < 0 ? 0.48 : -0.48, vy: random(world) * 0.4 - 0.2 };
		}
	}
	if (world.id === "space") {
		if (!world.playerY) world.playerY = 0.5;
		if (!world.objects.length || (world.objects.at(-1)?.x ?? 0) < width - 90 - random(world) * 80)
			world.objects.push({
				x: width + 12,
				y: random(world) * (height - 18),
				w: 8 + random(world) * 12,
				h: 8 + random(world) * 12,
			});
		for (const o of world.objects) o.x -= (210 + world.elapsed * 7) * d;
		if (
			world.objects.some(
				(o) =>
					o.x < width * 0.21 + 10 &&
					o.x + o.w > width * 0.21 - 10 &&
					Math.abs(o.y + o.h / 2 - world.playerY * height) < o.h / 2 + 8,
			)
		)
			world.status = "over";
		world.objects = world.objects.filter((o) => o.x + o.w > 0);
		world.score = Math.floor(world.elapsed * 8);
	}
	world.best = Math.max(world.best, world.score);
}

export function drawWorld(
	ctx: CanvasRenderingContext2D,
	world: World,
	width: number,
	height: number,
	twoPlayer = false,
) {
	ctx.clearRect(0, 0, width, height);
	ctx.fillStyle = "#090a0d";
	ctx.fillRect(0, 0, width, height);
	ctx.strokeStyle = "rgba(255,255,255,.10)";
	ctx.lineWidth = 1;
	ctx.setLineDash([4, 6]);
	ctx.beginPath();
	ctx.moveTo(0, height * 0.76);
	ctx.lineTo(width, height * 0.76);
	ctx.stroke();
	ctx.setLineDash([]);
	ctx.fillStyle = GAME_LIST.find((game) => game.id === world.id)?.color ?? "#fff";
	if (world.id === "snake") {
		const sx = width / 32,
			sy = height / 12;
		ctx.fillStyle = "#ffcf70";
		const food = world.objects[0];
		if (food) ctx.fillRect(food.x * sx + 2, food.y * sy + 2, sx - 4, sy - 4);
		world.snake.forEach((p, index) => {
			ctx.fillStyle = index ? "#6ebf87" : "#b8efc7";
			ctx.fillRect(p.x * sx + 1, p.y * sy + 1, sx - 2, sy - 2);
		});
	} else if (world.id === "pong") {
		ctx.fillStyle = "#ffcf70";
		ctx.fillRect(width * 0.035, world.paddles[0] * height - 18, 5, 36);
		ctx.fillRect(width * 0.955, world.paddles[1] * height - 18, 5, 36);
		ctx.beginPath();
		ctx.arc(world.ball.x * width, world.ball.y * height, 5, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "rgba(255,255,255,.45)";
		ctx.font = "12px system-ui";
		ctx.textAlign = "center";
		ctx.fillText(String(world.score), width / 2, 18);
	} else if (world.id === "flappy") {
		ctx.fillStyle = "#78caff";
		for (const o of world.objects) {
			const gap = o.y * height;
			ctx.fillRect(o.x, 0, o.w, gap);
			ctx.fillRect(o.x, gap + o.h * height, o.w, height);
		}
		ctx.beginPath();
		ctx.ellipse(width * 0.25, height * 0.5 + world.playerY, 10, 8, 0, 0, Math.PI * 2);
		ctx.fill();
	} else {
		for (const o of world.objects) {
			ctx.fillRect(o.x, o.y, o.w, o.h);
		}
		const y = world.id === "space" ? (world.playerY || 0.5) * height : height * 0.76 - 24 + world.playerY;
		if (world.id === "space") {
			ctx.beginPath();
			ctx.moveTo(width * 0.2 - 12, y);
			ctx.lineTo(width * 0.2 + 12, y - 9);
			ctx.lineTo(width * 0.2 + 12, y + 9);
			ctx.closePath();
			ctx.fill();
		} else
			ctx.fillRect(
				width * 0.09,
				y + (world.id === "dino" && world.ducking ? 12 : 0),
				world.id === "dino" ? 22 : 20,
				world.id === "dino" && world.ducking ? 12 : 24,
			);
	}
	if (world.status !== "running") {
		ctx.fillStyle = "rgba(0,0,0,.48)";
		ctx.fillRect(0, 0, width, height);
		ctx.fillStyle = "#fff";
		ctx.font = "600 13px system-ui";
		ctx.textAlign = "center";
		ctx.fillText(
			world.status === "over"
				? "Run ended · Restart to play again"
				: world.status === "paused"
					? "Paused · Press Resume"
					: "Ready · Press Start",
			width / 2,
			height / 2 + 4,
		);
	}
	void twoPlayer;
}
