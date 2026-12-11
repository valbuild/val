import { namesOfAdmins, whoCanGiveIt } from "./adminNames";

const profiles = {
  usr_erik: {
    fullName: "Erik Nordahl",
    email: "erik@company.com",
    avatar: null,
  },
  usr_cathy: {
    fullName: "Cathy Lund",
    email: "cathy@company.com",
    avatar: null,
  },
};

describe("namesOfAdmins", () => {
  test("names holders by profile id and by email", () => {
    expect(
      namesOfAdmins(
        {
          roles: { admin: ["val:settings:write"] },
          members: {
            usr_erik: { roles: ["admin"] },
            "Cathy@Company.com": { roles: ["admin"] },
            "newcomer@company.com": { roles: ["admin"] },
          },
          default: [],
        },
        profiles,
      ),
    ).toEqual(["Erik Nordahl", "Cathy Lund", "newcomer@company.com"]);
  });

  test("one person listed twice is named once", () => {
    expect(
      namesOfAdmins(
        {
          roles: { admin: ["val:settings:write"] },
          members: {
            usr_erik: { roles: ["admin"] },
            "erik@company.com": { roles: ["admin"] },
          },
        },
        profiles,
      ),
    ).toEqual(["Erik Nordahl"]);
  });

  test("where everyone can, nobody in particular is named", () => {
    expect(namesOfAdmins(undefined, profiles)).toEqual([]);
  });
});

describe("whoCanGiveIt", () => {
  test("reads as a sentence", () => {
    expect(whoCanGiveIt(["Erik Nordahl"])).toBe(
      "Erik Nordahl can give it to you.",
    );
    expect(whoCanGiveIt(["Erik Nordahl", "Cathy Lund", "Ola"])).toBe(
      "Erik Nordahl, Cathy Lund and Ola can give it to you.",
    );
    expect(whoCanGiveIt([])).toMatch(/Someone who can change/);
  });
});
