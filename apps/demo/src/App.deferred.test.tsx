import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { App } from "./App.js";

const probes = vi.hoisted(() => ({
  scenarioImports: 0,
  previewImports: 0,
  buildTransfer: vi.fn().mockResolvedValue("SCENARIO_XDR"),
}));

vi.mock("./scenarios.js", () => {
  probes.scenarioImports++;
  return {
    buildTransferScenario: probes.buildTransfer,
    buildBurnScenario: vi.fn(),
    buildUnlimitedApprovalScenario: vi.fn(),
    buildSwapScenario: vi.fn(),
  };
});

vi.mock("@soroclear/react", () => {
  probes.previewImports++;
  return {
    TransactionPreviewLoader: ({ tx }: { tx: string }) => <output>{tx}</output>,
  };
});

afterEach(cleanup);

it("loads neither scenario builders nor the preview module until a sample is selected", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(probes.scenarioImports).toBe(0);
  expect(probes.previewImports).toBe(0);

  await user.click(screen.getByRole("button", { name: "Simple transfer" }));
  expect(await screen.findByText("SCENARIO_XDR", { selector: "output" })).toBeTruthy();
  expect(probes.scenarioImports).toBe(1);
  expect(probes.previewImports).toBe(1);
  expect(probes.buildTransfer).toHaveBeenCalledTimes(1);
});
