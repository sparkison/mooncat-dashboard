import { expect, test } from "vitest"

import { formatMoney, formatRelative, plural, sized } from "./format"

test("money", () => expect(formatMoney(1216.61)).toBe("$1,216.61"))
test("relative time", () => {
  expect(formatRelative(null)).toBe("never")
  expect(formatRelative(1000, 1000 + 7200)).toBe("2 h ago")
})
test("plural", () => expect([plural(1, "polish", "polishes"), plural(2, "polish", "polishes")]).toEqual(["1 polish", "2 polishes"]))
test("image size keeps the version", () =>
  expect(sized("https://cdn.shopify.com/a.jpg?v=1", 300)).toBe("https://cdn.shopify.com/a.jpg?v=1&width=300"))
