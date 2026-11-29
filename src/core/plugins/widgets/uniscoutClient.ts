import { command } from "../../bridge";

export const UNI_SCOUT = "https://uniscout.uk";
export type School = { id: string; name: string; count: number };
export type Course = {
	id: string;
	institution_id: string;
	institution: string;
	display_title: string;
	qualification?: string;
	ucas_code?: string;
	entry_alevel?: string;
	entry_ib?: string;
	source_url?: string;
};
type CoursePage = { total: number; offset: number; limit: number; courses: Course[] };
const requests = new Map<string, Promise<unknown>>();
const cache = new Map<string, { value: unknown; expires: number }>();
let retryAt = 0;

function request(query: string, institution: string, offset: number, institutions: boolean): Promise<unknown> {
	const key = JSON.stringify([query, institution, offset, institutions]);
	const hit = cache.get(key);
	if (hit && hit.expires > Date.now()) return Promise.resolve(hit.value);
	const pending = requests.get(key);
	if (pending) return pending;
	if (Date.now() < retryAt) return Promise.reject(Error("UniScout is rate limiting requests. Please try again later."));
	const next = command("uniscout_courses", { query, institution, offset, institutions })
		.then((value) => {
			if (cache.size >= 40) {
				const oldest = cache.keys().next().value;
				if (oldest) cache.delete(oldest);
			}
			cache.set(key, { value, expires: Date.now() + 15 * 60_000 });
			return value;
		})
		.catch((error: unknown) => {
			if (String(error).includes("rate limit")) retryAt = Date.now() + 60_000;
			throw error;
		})
		.finally(() => requests.delete(key));
	requests.set(key, next);
	return next;
}

function object(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object") throw Error("Invalid UniScout response");
	return value as Record<string, unknown>;
}

export async function schools(): Promise<School[]> {
	const { institutions } = object(await request("", "", 0, true));
	if (!Array.isArray(institutions)) throw Error("Invalid university list");
	return institutions
		.map(object)
		.flatMap(({ id, name, count }) =>
			typeof id === "string" && /^\d+$/.test(id) && typeof name === "string" && typeof count === "number"
				? [{ id, name, count }]
				: [],
		);
}

export async function courses(query: string, institution: string, offset: number): Promise<CoursePage> {
	const page = object(await request(query, institution, offset, false));
	if (
		!Array.isArray(page.courses) ||
		typeof page.total !== "number" ||
		page.offset !== offset ||
		typeof page.limit !== "number" ||
		page.limit < 1
	)
		throw Error("Invalid course page");
	const results = page.courses.map(object).flatMap((row) => {
		const { id, institution_id, institution, display_title } = row;
		if (
			typeof id !== "string" ||
			typeof institution_id !== "string" ||
			typeof institution !== "string" ||
			typeof display_title !== "string"
		)
			return [];
		const course: Course = { id, institution_id, institution, display_title };
		for (const name of ["qualification", "ucas_code", "entry_alevel", "entry_ib", "source_url"] as const) {
			if (typeof row[name] === "string") course[name] = row[name];
		}
		return [course];
	});
	return { total: page.total, offset, limit: page.limit, courses: results };
}

export function clearUniScoutCache() {
	cache.clear();
}
