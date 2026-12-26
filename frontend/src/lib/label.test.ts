import { expect, test } from "vitest"

import { findTitle, gtin } from "./label"

const shop = ["Jasmine Dragon", "Sugarfuel Brain Calories", "Raven", "Raven II", "Acidic", "The Avatar State"].map((title) => ({ title }))
const find = (text: string) => findTitle(text, shop)?.title ?? null

// text exactly as read from photos of two boxes
test("reads real labels", () => {
  expect(find("c\n| n\nJASMINE DRAGON\n|\nee\nSSS\nSee Fereshthalate, ion Powder, |\nPhosphoric Acid")).toBe("Jasmine Dragon")
  expect(find("SUGAREU EL\nBRAIN CALORIES\nINGREDIENTS: Butyl Acetate é\nAcatate")).toBe("Sugarfuel Brain Calories")
})
test("prefers the longer name", () => expect(find("mooncat\nRAVEN II\nINGREDIENTS")).toBe("Raven II"))
test("doesn't guess from ingredients or branding", () => {
  expect(find("| West, Adipic Acid/Neopentyl Acidit\nStearalkonium")).toBeNull()
  expect(find("AVATAR\nTHE LAST AIRBENDER\nmooncat\nMOONCAT.COM")).toBeNull()
})
test("barcodes are padded alike", () => {
  expect(gtin("810065566867")).toBe("00810065566867")
  expect(gtin("0810065566867")).toBe("00810065566867")
  expect(gtin("https://x")).toBeNull()
})
