import { check } from "@valbuild/checks";

check("slow", { timeout: 120_000 }, async () => {});
