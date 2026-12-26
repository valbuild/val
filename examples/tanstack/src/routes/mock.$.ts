import { createFileRoute } from "@tanstack/react-router";
import { mockServices } from "../integrations/mock/server";

/** The addresses the fake services answer at. An app of your own has none. */
export const Route = createFileRoute("/mock/$")({
  server: {
    handlers: {
      GET: ({ request }) => mockServices(request),
      PUT: ({ request }) => mockServices(request),
    },
  },
});
