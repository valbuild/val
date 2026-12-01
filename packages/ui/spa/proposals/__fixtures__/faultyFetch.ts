import { installCountingFetch, type CountingFetch } from "./countingFetch";

/**
 * The network between the Studio and Val's API, with faults: the edge the
 * tool matrix (`codeToolFaults.test.ts`) breaks. It answers as
 * `installCountingFetch` does -- content behind Val's relay, one proposal
 * with code staged -- until a rule says otherwise for a request.
 *
 * Only the network fails here. Everything that sends the request and reads
 * its answer is the product's.
 */
export type Fault =
  /** No answer at all: what `fetch` does when the connection drops. */
  | { kind: "drop" }
  /** Never answers. Only a deadline ends the wait. */
  | { kind: "hang" }
  /** An answer, as content or Val's relay would give it. */
  | { kind: "answer"; status: number; body: unknown }
  /** Something happens first (another tab stages), then it is answered. */
  | { kind: "before"; run: () => Promise<void> };

export type FaultRule = {
  method?: string;
  /** As `CountedRequest.route` names it: below `/api/val`, `:name` for the proposal. */
  route: string;
  /** How many matching requests it breaks; every one when not given. */
  times?: number;
};

export type FaultyFetch = {
  counted: CountingFetch;
  fault(rule: FaultRule, fault: Fault): void;
  /** Every request the product sent, faulted or not, as `METHOD route`. */
  sent: string[];
  /** Send as another tab would: straight to the network, past the rules. */
  asAnotherTab(
    method: string,
    route: string,
    body?: unknown,
  ): Promise<{ status: number; body: unknown }>;
  restore(): void;
};

type Rule = FaultRule & { fault: Fault; left: number };

export function installFaultyFetch(name: string): FaultyFetch {
  const counted = installCountingFetch();
  const bag: { fetch?: unknown } = globalThis;
  const answering = bag.fetch;
  if (typeof answering !== "function") {
    throw new Error("The counting fetch did not install a fetch.");
  }
  const send = (input: unknown, init?: unknown): Promise<unknown> =>
    Promise.resolve(answering(input, init));
  const rules: Rule[] = [];
  const sent: string[] = [];
  bag.fetch = async (input: unknown, init?: { method?: string }) => {
    const method = init?.method ?? "GET";
    const path = String(input).split("?")[0] ?? "";
    const route = path.slice("/api/val".length).replace(`/${name}`, "/:name");
    sent.push(`${method} ${route}`);
    const rule = rules.find(
      (each) =>
        each.left > 0 &&
        each.route === route &&
        (each.method === undefined || each.method === method),
    );
    if (rule === undefined) return send(input, init);
    rule.left -= 1;
    const fault = rule.fault;
    if (fault.kind === "drop") throw new TypeError("Failed to fetch");
    if (fault.kind === "hang") return new Promise<never>(() => {});
    if (fault.kind === "before") {
      await fault.run();
      return send(input, init);
    }
    return {
      ok: fault.status >= 200 && fault.status < 300,
      status: fault.status,
      statusText: "",
      headers: new Headers(),
      text: async () => JSON.stringify(fault.body),
    };
  };
  return {
    counted,
    sent,
    fault(rule, fault) {
      rules.push({ ...rule, fault, left: rule.times ?? Infinity });
    },
    async asAnotherTab(method, route, body) {
      const res = await send(
        `/api/val${route.replace("/:name", `/${name}`)}`,
        body === undefined
          ? { method }
          : {
              method,
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            },
      );
      if (
        typeof res !== "object" ||
        res === null ||
        !("status" in res) ||
        typeof res.status !== "number" ||
        !("text" in res) ||
        typeof res.text !== "function"
      ) {
        throw new Error("The network answered with something not a response.");
      }
      const text: unknown = await res.text();
      return {
        status: res.status,
        body: typeof text === "string" && text !== "" ? JSON.parse(text) : null,
      };
    },
    restore() {
      bag.fetch = answering;
      counted.restore();
    },
  };
}
