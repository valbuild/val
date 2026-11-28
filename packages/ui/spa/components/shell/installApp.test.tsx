/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { AccountPanel, type ShellInstall } from "./AccountPanel";
import { InstallAppGuide } from "./InstallAppDialog";
import {
  isIosSafari,
  siteStudioInstallUrl,
  studioAppIconOf,
} from "../../studioApp/studioApp";
import { readThemeSettings } from "../../hooks/themeSettings";

/**
 * Putting the Studio on the home screen, from the account panel: the panel
 * that is per person and per device.
 */

function panel(install: ShellInstall | undefined, mobile = true) {
  return (
    <AccountPanel
      breakpoint={mobile ? "mobile" : "desktop"}
      theme="dark"
      onThemeChange={() => undefined}
      autoSave={false}
      install={install}
      onClose={() => undefined}
    />
  );
}

describe("the button in the account panel", () => {
  test("asks the browser to install it, where the browser offered to", () => {
    const install = jest.fn(async () => undefined);
    render(panel({ kind: "prompt", install }));
    fireEvent.click(screen.getByRole("button", { name: /Add to home/ }));
    expect(install).toHaveBeenCalledTimes(1);
  });

  test("on a computer it is installing an app, not a home screen", () => {
    render(panel({ kind: "prompt", install: async () => undefined }, false));
    expect(screen.getByRole("button", { name: /Install app/ })).not.toBeNull();
  });

  test("on an iPhone, opens the guide", () => {
    const onOpen = jest.fn();
    render(panel({ kind: "guide", onOpen }));
    fireEvent.click(screen.getByRole("button", { name: /Add to home/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  test("in a proposal, says before the tap that it is added from the site", () => {
    const onOpen = jest.fn();
    render(panel({ kind: "site", host: "www.example.com", onOpen }));
    const button = screen.getByRole("button", { name: /Add to home/ });
    expect(button.textContent).toContain("www.example.com");
    expect(button.textContent).toContain("a proposal is not added");
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  test("is not offered where it cannot be done, or already has been", () => {
    render(panel(undefined));
    expect(screen.queryByText("This device")).toBeNull();
  });
});

function guide(props: Partial<Parameters<typeof InstallAppGuide>[0]>) {
  return (
    <InstallAppGuide
      guide="open"
      install={{ kind: "none" }}
      ios={false}
      siteUrl={null}
      iconSrc="/api/val/icons/val-180.png"
      onClose={() => undefined}
      {...props}
    />
  );
}

describe("the install guide", () => {
  test("on an iPhone: Share first, then Add to Home Screen in its menu, then Add", () => {
    render(guide({ ios: true }));
    const dialog = screen.getByRole("dialog", { name: "Add to Home Screen" });
    const steps = within(dialog).getAllByRole("listitem");
    expect(steps).toHaveLength(3);
    expect(steps[0].textContent).toContain("Share");
    // Not the ••• menu: Share is where it starts.
    expect(steps[0].textContent).not.toContain("•••");
    expect(steps[1].textContent).toContain("Add to Home Screen");
  });

  test("fits a phone's screen: it scrolls rather than running off it", () => {
    render(guide({ ios: true }));
    const dialog = screen.getByRole("dialog", { name: "Add to Home Screen" });
    expect(dialog.className).toContain("overflow-y-auto");
    expect(dialog.className).toContain("max-h-[calc(100dvh-2rem)]");
  });

  test("in a proposal: shows the move to the site before making it", () => {
    render(guide({ ios: true, siteUrl: "https://www.example.com" }));
    const dialog = screen.getByRole("dialog", {
      name: "Add to home from your site",
    });
    // No steps for the proposal itself: it is not what gets added.
    expect(within(dialog).queryAllByRole("listitem")).toHaveLength(0);
    expect(dialog.textContent).toContain("Proposal");
    expect(dialog.textContent).toContain("Your site");
    expect(
      within(dialog).getByRole("button", {
        name: /Continue to www.example.com/,
      }),
    ).not.toBeNull();
  });

  test("after the move: says it happened, above the steps", () => {
    render(guide({ guide: "arrived", ios: true }));
    const dialog = screen.getByRole("dialog", { name: "Add to Home Screen" });
    expect(dialog.textContent).toContain("You're on");
    expect(dialog.textContent).toContain("your site's Studio");
  });

  test("after the move in a browser that offers to install: its button", () => {
    const install = jest.fn(async () => undefined);
    render(guide({ guide: "arrived", install: { kind: "prompt", install } }));
    fireEvent.click(screen.getByRole("button", { name: /Install app/ }));
    expect(install).toHaveBeenCalledTimes(1);
  });
});

describe("the way to the site's Studio", () => {
  test("opens its content view with the guide asked for", () => {
    expect(siteStudioInstallUrl("https://www.example.com/")).toBe(
      "https://www.example.com/val/~?val_install=1",
    );
  });
});

describe("isIosSafari", () => {
  const nav = (userAgent: string, maxTouchPoints = 0) => ({
    userAgent,
    maxTouchPoints,
  });
  test("an iPhone's Safari, and an iPad asking for the desktop site", () => {
    expect(
      isIosSafari(
        nav(
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
        ),
      ),
    ).toBe(true);
    expect(
      isIosSafari(
        nav(
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
          5,
        ),
      ),
    ).toBe(true);
  });
  test("not a Mac, and not Chrome on an iPhone", () => {
    expect(
      isIosSafari(
        nav(
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
        ),
      ),
    ).toBe(false);
    expect(
      isIosSafari(
        nav(
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1",
        ),
      ),
    ).toBe(false);
  });
});

describe("the project's logo as the app's icon", () => {
  const logo = { path: "/public/val/brand/mark_a1b2c.png", alt: null };
  const png = { width: 512, height: 512, mimeType: "image/png" };
  const published = new Map<string, string>();

  test("a published, square mark big enough to install with", () => {
    expect(studioAppIconOf(logo, png, published)).toEqual({
      src: "/val/brand/mark_a1b2c.png",
      type: "image/png",
      sizes: "512x512",
    });
  });

  test("an SVG is any size", () => {
    expect(
      studioAppIconOf(
        { path: "/public/val/brand/mark.svg", alt: null },
        { mimeType: "image/svg+xml" },
        published,
      ),
    ).toMatchObject({ type: "image/svg+xml", sizes: "any" });
  });

  test("a remote logo is its own URL", () => {
    const path = "https://remote.val.build/file/p/x/mark.png";
    expect(studioAppIconOf({ path, alt: null }, png, published)?.src).toBe(
      path,
    );
  });

  test("keeps Val's for a logo it could not stand on a home screen", () => {
    // Only this session can read a logo that is not published yet.
    expect(
      studioAppIconOf(logo, png, new Map([[logo.path, "patch-1"]])),
    ).toBeNull();
    // A wordmark.
    expect(
      studioAppIconOf(logo, { ...png, width: 800, height: 200 }, published),
    ).toBeNull();
    // Too small for the browser to offer to install it.
    expect(
      studioAppIconOf(logo, { ...png, width: 64, height: 64 }, published),
    ).toBeNull();
    // Dimensions never read from the bytes.
    expect(
      studioAppIconOf(logo, { mimeType: "image/png" }, published),
    ).toBeNull();
    expect(studioAppIconOf(null, png, published)).toBeNull();
  });
});

describe("readThemeSettings, for the app icon", () => {
  test("keeps what was read from the logo's bytes beside it", () => {
    expect(
      readThemeSettings({
        theme: {
          logo: {
            path: "/public/val/brand/mark_a1b2c.png",
            width: 512,
            height: 512,
            mimeType: "image/png",
          },
        },
      }).logoImage,
    ).toEqual({ width: 512, height: 512, mimeType: "image/png" });
  });
});
