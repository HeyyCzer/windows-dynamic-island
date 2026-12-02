import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";

type Phase = "activating" | "listening" | "thinking" | "speaking" | "dismissing";
type Config = { style: string; intensity: number; speed: number; orbSize: number; reduceMotion: boolean; phase: Phase };

const query = new URLSearchParams(location.search);
const config: Config = {
	style: query.get("style") === "orb" ? "orb" : "edgeGlow",
	intensity: Math.max(10, Math.min(100, Number(query.get("intensity") || 65))),
	speed: Math.max(10, Math.min(100, Number(query.get("speed") || 50))),
	orbSize: Math.max(140, Math.min(520, Number(query.get("orbSize") || 280))),
	reduceMotion: query.get("reduceMotion") === "1",
	phase: (["activating", "listening", "thinking", "speaking"].includes(query.get("phase") || "")
		? query.get("phase")
		: "activating") as Phase,
};

export function IslandIntelligenceOverlay() {
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const context = canvas.getContext("2d", { alpha: true, desynchronized: true });
		if (!context) return;
		const ctx = context;
		let live = true;
		let frame = 0;
		let lastDraw = 0;
		let startedAt = performance.now();
		let audioLevel = 0;
		let phase: Phase = config.phase;
		let displayWidth = 0;
		let displayHeight = 0;
		let ratio = 1;
		const resize = () => {
			displayWidth = window.innerWidth;
			displayHeight = window.innerHeight;
			ratio = Math.min(
				1.5,
				window.devicePixelRatio || 1,
				Math.sqrt(4_194_304 / Math.max(1, displayWidth * displayHeight)),
			);
			canvas.width = Math.max(1, Math.round(displayWidth * ratio));
			canvas.height = Math.max(1, Math.round(displayHeight * ratio));
			canvas.style.width = `${displayWidth}px`;
			canvas.style.height = `${displayHeight}px`;
		};
		resize();
		const root = document.documentElement;
		const body = document.body;
		const appRoot = document.getElementById("root");
		const savedStyles = [root, body, appRoot].map((element) =>
			element
				? {
						element,
						backgroundColor: element.style.backgroundColor,
						margin: element.style.margin,
						overflow: element.style.overflow,
					}
				: undefined,
		);
		for (const element of [root, body, appRoot]) {
			if (!element) continue;
			element.style.backgroundColor = "transparent";
			element.style.margin = "0";
			element.style.overflow = "hidden";
		}
		window.addEventListener("resize", resize);
		let stopAudio: (() => void) | undefined;
		let paint = () => {};
		void listen<number>("island-intelligence://audio-level", (event) => {
			audioLevel = Math.max(0, Math.min(1, event.payload));
			if (config.reduceMotion) paint();
		}).then((off) => {
			stopAudio = off;
		});
		let stopState: (() => void) | undefined;
		void listen<Phase>("island-intelligence://state", (event) => {
			phase = event.payload;
			if (phase === "activating" || phase === "dismissing") startedAt = performance.now();
			if (config.reduceMotion) paint();
		}).then((off) => {
			stopState = off;
		});

		function rgba(color: string, alpha: number) {
			return color.replace("rgb", "rgba").replace(")", `, ${alpha})`);
		}

		function edgeGlow(now: number) {
			const base = config.intensity / 100;
			const phaseFactor =
				phase === "listening" || phase === "speaking"
					? 0.42 + audioLevel * 0.85
					: phase === "thinking"
						? 0.72 + Math.sin(now / 850) * 0.12
						: 0.6;
			const enter = Math.min(1, (now - startedAt) / 620);
			const colors = ["rgb(100,160,255)", "rgb(151,111,255)", "rgb(255,119,181)", "rgb(112,220,214)"];
			const thickness = Math.min(86, Math.max(24, Math.min(displayWidth, displayHeight) * 0.035));
			const pulse = config.reduceMotion ? 1 : 0.94 + Math.sin(now / (1900 - config.speed * 11)) * 0.06;
			const exit = phase === "dismissing" ? Math.max(0, 1 - (now - startedAt) / 420) : 1;
			const drawEdge = (edge: "top" | "right" | "bottom" | "left", index: number) => {
				ctx.save();
				const vertical = edge === "left" || edge === "right";
				const length = vertical ? displayHeight : displayWidth;
				const horizontalGradient = vertical
					? ctx.createLinearGradient(
							edge === "left" ? 0 : displayWidth,
							0,
							edge === "left" ? thickness : displayWidth - thickness,
							0,
						)
					: ctx.createLinearGradient(
							0,
							edge === "top" ? 0 : displayHeight,
							0,
							edge === "top" ? thickness : displayHeight - thickness,
						);
				const gradient = horizontalGradient;
				gradient.addColorStop(
					0,
					rgba(colors[(index + Math.floor(now / 4200)) % colors.length], 0.03 * base * phaseFactor * enter * exit),
				);
				gradient.addColorStop(
					0.1,
					rgba(colors[(index + Math.floor(now / 4200)) % colors.length], 0.12 * base * phaseFactor * enter * exit),
				);
				gradient.addColorStop(
					0.52,
					rgba(colors[(index + Math.floor(now / 4200)) % colors.length], 0.04 * base * phaseFactor * enter * exit),
				);
				gradient.addColorStop(1, "rgba(0,0,0,0)");
				ctx.fillStyle = gradient;
				ctx.filter = "blur(3px)";
				if (edge === "top") ctx.fillRect(0, 0, displayWidth, thickness);
				if (edge === "bottom") ctx.fillRect(0, displayHeight - thickness, displayWidth, thickness);
				if (edge === "left") ctx.fillRect(0, 0, thickness, displayHeight);
				if (edge === "right") ctx.fillRect(displayWidth - thickness, 0, thickness, displayHeight);
				ctx.filter = "none";
				ctx.strokeStyle = rgba(colors[(index + 1) % colors.length], 0.6 * base * phaseFactor * enter * pulse * exit);
				ctx.lineWidth = 1.5;
				ctx.shadowColor = colors[index];
				ctx.shadowBlur = 18 * base * phaseFactor * exit;
				ctx.beginPath();
				if (edge === "top") {
					ctx.moveTo(0, 1);
					ctx.lineTo(displayWidth, 1);
				}
				if (edge === "bottom") {
					ctx.moveTo(0, displayHeight - 1);
					ctx.lineTo(displayWidth, displayHeight - 1);
				}
				if (edge === "left") {
					ctx.moveTo(1, 0);
					ctx.lineTo(1, displayHeight);
				}
				if (edge === "right") {
					ctx.moveTo(displayWidth - 1, 0);
					ctx.lineTo(displayWidth - 1, displayHeight);
				}
				ctx.stroke();
				ctx.shadowBlur = 0;
				const sparkle = (now / (18 - config.speed * 0.13) + (index * length) / 4) % length;
				const bloomX = vertical ? (edge === "left" ? thickness : displayWidth - thickness) : sparkle;
				const bloomY = vertical ? sparkle : edge === "top" ? thickness : displayHeight - thickness;
				const bloom = ctx.createRadialGradient(bloomX, bloomY, 0, bloomX, bloomY, thickness * 0.7);
				bloom.addColorStop(0, rgba(colors[(index + 2) % colors.length], 0.14 * base * phaseFactor));
				bloom.addColorStop(1, "rgba(0,0,0,0)");
				ctx.fillStyle = bloom;
				if (vertical) ctx.fillRect(edge === "left" ? 0 : displayWidth - thickness, 0, thickness, displayHeight);
				else ctx.fillRect(0, edge === "top" ? 0 : displayHeight - thickness, displayWidth, thickness);
				ctx.restore();
			};
			["top", "right", "bottom", "left"].forEach((edge, index) => {
				drawEdge(edge as "top" | "right" | "bottom" | "left", index);
			});
		}

		function glassOrb(now: number) {
			const cx = displayWidth / 2;
			const cy = Math.min(displayHeight * 0.32, displayHeight / 2);
			const radius = Math.min(config.orbSize / 2, displayWidth * 0.22, displayHeight * 0.34);
			const strength = config.intensity / 100;
			const motion =
				phase === "listening" || phase === "speaking"
					? audioLevel
					: phase === "thinking"
						? 0.18 + Math.sin(now / 440) * 0.08
						: 0.08;
			const exit = phase === "dismissing" ? Math.max(0, 1 - (now - startedAt) / 420) : 1;
			ctx.save();
			ctx.globalAlpha = Math.min(1, (now - startedAt) / 500) * exit;
			ctx.shadowColor = "rgba(130,160,255,.48)";
			ctx.shadowBlur = radius * (0.28 + motion * 0.8);
			const shell = ctx.createRadialGradient(cx - radius * 0.32, cy - radius * 0.42, radius * 0.06, cx, cy, radius);
			shell.addColorStop(0, `rgba(255,255,255,${0.19 * strength})`);
			shell.addColorStop(0.28, `rgba(190,210,255,${0.1 * strength})`);
			shell.addColorStop(0.68, `rgba(96,107,180,${0.17 * strength})`);
			shell.addColorStop(0.94, `rgba(198,214,255,${0.38 * strength})`);
			shell.addColorStop(1, `rgba(255,255,255,${0.16 * strength})`);
			ctx.fillStyle = shell;
			ctx.beginPath();
			ctx.arc(cx, cy, radius, 0, Math.PI * 2);
			ctx.fill();
			ctx.save();
			ctx.beginPath();
			ctx.arc(cx, cy, radius * 0.94, 0, Math.PI * 2);
			ctx.clip();
			for (let i = 0; i < 4; i++) {
				const angle = now / (4500 - config.speed * 27) + (i * Math.PI) / 2;
				const fx = cx + Math.cos(angle) * radius * (0.21 + motion * 0.12);
				const fy = cy + Math.sin(angle * 0.83) * radius * (0.18 + motion * 0.12);
				const fluid = ctx.createRadialGradient(fx, fy, 0, fx, fy, radius * 0.92);
				const colors = [
					[90, 148, 255],
					[168, 106, 255],
					[255, 118, 190],
					[115, 225, 218],
				];
				const [r, g, b] = colors[i];
				fluid.addColorStop(0, `rgba(${r},${g},${b},${0.25 * strength})`);
				fluid.addColorStop(0.55, `rgba(${r},${g},${b},${0.11 * strength})`);
				fluid.addColorStop(1, "rgba(0,0,0,0)");
				ctx.fillStyle = fluid;
				ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
			}
			ctx.globalCompositeOperation = "screen";
			ctx.lineWidth = Math.max(2, radius * 0.018);
			ctx.shadowBlur = radius * 0.16;
			for (let index = 0; index < 3; index++) {
				const shift = now / (1200 - config.speed * 4) + index * 2;
				ctx.strokeStyle = `rgba(220,235,255,${(0.2 + motion * 0.24) * strength})`;
				ctx.shadowColor = "rgba(160,190,255,.7)";
				ctx.beginPath();
				ctx.moveTo(cx - radius, cy + Math.sin(shift) * radius * 0.3);
				ctx.bezierCurveTo(
					cx - radius * 0.32,
					cy - radius * 0.48 + Math.cos(shift) * radius * 0.15,
					cx + radius * 0.25,
					cy + radius * 0.46 + Math.sin(shift) * radius * 0.14,
					cx + radius,
					cy + Math.cos(shift + 1) * radius * 0.26,
				);
				ctx.stroke();
			}
			ctx.restore();
			ctx.shadowBlur = 0;
			const highlight = ctx.createRadialGradient(
				cx - radius * 0.4,
				cy - radius * 0.48,
				0,
				cx - radius * 0.4,
				cy - radius * 0.48,
				radius * 0.66,
			);
			highlight.addColorStop(0, "rgba(255,255,255,.34)");
			highlight.addColorStop(0.25, "rgba(255,255,255,.12)");
			highlight.addColorStop(1, "rgba(255,255,255,0)");
			ctx.fillStyle = highlight;
			ctx.beginPath();
			ctx.arc(cx, cy, radius * 0.94, 0, Math.PI * 2);
			ctx.fill();
			ctx.strokeStyle = `rgba(255,255,255,${0.55 * strength})`;
			ctx.lineWidth = Math.max(1.5, radius * 0.012);
			ctx.beginPath();
			ctx.arc(cx, cy, radius * 0.96, -2.5, 2.1);
			ctx.stroke();
			ctx.restore();
		}

		const render = (now: number) => {
			if (!live) return;
			if (!config.reduceMotion && now - lastDraw < 32) {
				frame = requestAnimationFrame(render);
				return;
			}
			lastDraw = now;
			ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
			ctx.clearRect(0, 0, displayWidth, displayHeight);
			if (config.style === "orb") glassOrb(now);
			else edgeGlow(now);
			if (!config.reduceMotion) frame = requestAnimationFrame(render);
		};
		paint = () => {
			if (live && config.reduceMotion) frame = requestAnimationFrame(render);
		};
		frame = requestAnimationFrame(render);
		return () => {
			live = false;
			cancelAnimationFrame(frame);
			window.removeEventListener("resize", resize);
			stopAudio?.();
			stopState?.();
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			for (const saved of savedStyles) {
				if (!saved) continue;
				saved.element.style.backgroundColor = saved.backgroundColor;
				saved.element.style.margin = saved.margin;
				saved.element.style.overflow = saved.overflow;
			}
		};
	}, []);

	return (
		<canvas ref={canvasRef} className="pointer-events-none fixed inset-0 block" style={{ background: "transparent" }} />
	);
}

