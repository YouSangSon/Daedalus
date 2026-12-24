// 앱에 든 구성 요소 목록(SBOM)을 CycloneDX 1.6으로 만든다. 새 취약점이 나왔을 때 이 앱이 해당하는지 찾는 데 쓴다.
import { randomUUID } from "node:crypto";

/** 구성 요소를 가리키는 세계 공통 이름(package-url) */
export const purl = (type, name, version) => `pkg:${type}/${name.split("/").map(encodeURIComponent).join("/")}${version ? `@${encodeURIComponent(version)}` : ""}`;

/** `pnpm list --json`의 나무에서 누가 무엇을 바로 쓰는지 뽑는다. 되풀이되는 가지는 pnpm이 한 번만 펼친다. */
export function npmEdges(root, tree) {
  const edges = {};
  const walk = (ref, { dependencies = {} }) => {
    const children = Object.values(dependencies).map((d) => [purl("npm", d.from, d.version), d]);
    edges[ref] = [...new Set([...(edges[ref] ?? []), ...children.map(([child]) => child)])];
    children.forEach((child) => walk(...child));
  };
  walk(root, tree);
  return edges;
}

/** `edges`에 없는 것은 의존 관계를 모르는 것이고, `opaque`는 목록에 따로 적지 못한 다른 라이브러리를 속에 품은 것이다. */
export function sbom(app, parts, edges, opaque) {
  const known = new Set(parts.map((p) => p.purl));
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    serialNumber: `urn:uuid:${randomUUID()}`,
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      lifecycles: [{ phase: "build" }],
      tools: { components: [{ type: "application", name: "scripts/third-party-notices.mjs", version: app.version }] },
      manufacturer: { name: app.publisher },
      component: {
        type: "application",
        "bom-ref": app.purl,
        name: app.name,
        version: app.version,
        publisher: app.publisher,
        purl: app.purl,
        properties: [{ name: "daedalus:platform", value: app.platform }],
        components: app.parts,
      },
    },
    components: parts.map(({ name, version, license, url, publisher, purl, sha }) => ({
      type: "library",
      "bom-ref": purl,
      name,
      version: version ?? "unknown",
      publisher: publisher?.replace(/ *<?[^\s<,]+@[^\s>,]+>?/g, "") || "unknown", // 남의 이메일은 옮기지 않는다
      licenses: [license === "Unknown" ? { license: { name: "unknown" } } : { expression: license.replace(/ ?\/ ?/g, " OR ") }],
      purl,
      ...(sha ? { hashes: [{ alg: `SHA-${sha.length * 4}`, content: sha }] } : { properties: [{ name: "daedalus:unknown", value: "hash" }] }),
      ...(url && { externalReferences: [{ type: "website", url }] }),
    })),
    dependencies: Object.entries(edges).map(([ref, uses]) => ({ ref, dependsOn: uses.filter((to) => known.has(to)) })),
    compositions: [{ aggregate: "incomplete", assemblies: opaque }],
  };
}
