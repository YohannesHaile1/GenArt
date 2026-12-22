import { vi } from "vitest";

// jsdom lacks object URLs; shared stub for UI tests.
let n = 0;
Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: vi.fn(() => `blob:fake/${++n}`) });
Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: vi.fn() });
