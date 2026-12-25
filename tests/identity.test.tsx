import { readFileSync, existsSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import manifest from "../package.json";
import AppShell from "../src/renderer/components/layout/AppShell";
import PiperSetup from "../src/renderer/pages/PiperSetup";

describe("Identidade do NaafAI", () => {
  it("usa o nome próprio na janela e no pacote do Windows", () => {
    expect(manifest.name).toBe("naafai");
    expect(manifest.productName).toBe("NaafAI");
    expect(manifest.build.appId).toBe("com.alissonrodrigo.naafai");
    const html = readFileSync("src/renderer/index.html", "utf8");
    expect(html).toContain(`<title>${manifest.productName}</title>`);
    expect(manifest.build.extraResources).toContainEqual({ from: manifest.build.icon, to: "naafai.png" });
    expect(existsSync(manifest.build.icon)).toBe(true);
    expect(readFileSync(manifest.build.win.icon).readUInt16LE(2)).toBe(1);
    expect(manifest.build.files).toContain("THIRD-PARTY-NOTICES.md");
  });

  it("mostra a marca e o crédito nas boas-vindas e na navegação", () => {
    const intro = renderToStaticMarkup(<PiperSetup onComplete={() => {}} />);
    const shell = renderToStaticMarkup(
      <AppShell activeTab="dashboard" onTabChange={() => {}}>Início</AppShell>,
    );
    for (const html of [intro, shell]) {
      expect(html.replace(/<[^>]+>/g, "")).toContain(manifest.productName);
      expect(html).toContain("naafai.svg");
      expect(html).toContain("Base F.E.R.R.O · ForTech Digital");
    }
    expect(intro).toContain("Configurar voz");
    expect(shell).toContain(`v${manifest.version}`);
  });
});
