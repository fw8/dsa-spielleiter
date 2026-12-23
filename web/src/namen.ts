import type { Eigenschaft, Heldentyp } from "../../src/modell.js";

export const EIGENSCHAFT_NAMEN: Record<Eigenschaft, string> = {
  mut: "Mut",
  klugheit: "Klugheit",
  charisma: "Charisma",
  geschicklichkeit: "Geschicklichkeit",
  koerperkraft: "Körperkraft",
};

export const TYP_NAMEN: Record<Heldentyp, string> = {
  abenteurer: "Abenteurer",
  krieger: "Krieger",
  zwerg: "Zwerg",
  elf: "Elf",
  magier: "Magier",
};

export const ZUSTAND_NAMEN = { handlungsfaehig: "", bewusstlos: "bewusstlos", tot: "tot" } as const;
