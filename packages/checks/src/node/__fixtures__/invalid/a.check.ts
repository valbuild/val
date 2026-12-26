import { check } from "@valbuild/checks";

check("same name", async () => {});
check("needs nobody", { signIn: "ghost" }, async () => {});
