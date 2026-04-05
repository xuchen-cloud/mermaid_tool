import { loadRecentWorkspaces, saveRecentWorkspaces, storageKeys } from "@/services/storage";

describe("recent workspace storage", () => {
  it("round-trips recent workspaces and keeps the order", () => {
    saveRecentWorkspaces([
      {
        rootPath: "/ws/alpha",
        label: "alpha",
        lastOpenedAt: 20
      },
      {
        rootPath: "/ws/beta",
        label: "beta",
        lastOpenedAt: 10
      }
    ]);

    expect(loadRecentWorkspaces()).toEqual([
      {
        rootPath: "/ws/alpha",
        label: "alpha",
        lastOpenedAt: 20
      },
      {
        rootPath: "/ws/beta",
        label: "beta",
        lastOpenedAt: 10
      }
    ]);
  });

  it("ignores malformed recent workspace payloads", () => {
    window.localStorage.setItem(storageKeys.recentWorkspaces, "{\"broken\":true}");
    expect(loadRecentWorkspaces()).toEqual([]);
  });
});
