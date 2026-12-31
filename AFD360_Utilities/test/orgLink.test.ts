import { describe, expect, it } from "vitest";
import { orgHref } from "../shared/orgLink.ts";

const MY_DOMAIN = "https://finsdc3.my.salesforce.com";

describe("org links in agent replies", () => {
  it("points org-relative links at My Domain", () => {
    expect(orgHref("/lightning/r/Case/500am00000poBvmAAE/view", MY_DOMAIN)).toBe(`${MY_DOMAIN}/lightning/r/Case/500am00000poBvmAAE/view`);
  });

  it("swaps the platform's salesforce.rel prefix for My Domain", () => {
    expect(orgHref("https://salesforce.rel/lightning/r/Task/00Tiw000003EPZVEA4/view", MY_DOMAIN)).toBe(
      `${MY_DOMAIN}/lightning/r/Task/00Tiw000003EPZVEA4/view`,
    );
  });

  it("leaves other links alone", () => {
    expect(orgHref("https://help.salesforce.com/s/articleView", MY_DOMAIN)).toBe("https://help.salesforce.com/s/articleView");
    expect(orgHref("https://salesforce.related.example/x", MY_DOMAIN)).toBe("https://salesforce.related.example/x");
    expect(orgHref(undefined, MY_DOMAIN)).toBeUndefined();
  });
});
