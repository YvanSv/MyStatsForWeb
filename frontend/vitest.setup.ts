import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { clearCache } from "./app/services/cache";

// Démonte les composants rendus entre deux tests
afterEach(() => cleanup());
// Le cache des réponses de l'API ne doit pas passer d'un test à l'autre
afterEach(() => clearCache());
