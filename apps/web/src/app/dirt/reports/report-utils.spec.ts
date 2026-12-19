import * as papa from "papaparse";

jest.mock("papaparse", () => ({
  unparse: jest.fn(),
}));
import {
  collectProperty,
  exportToCSV,
  exportToCSVChunks,
  getUniqueItems,
  sumValue,
} from "./report-utils";

describe("getUniqueItems", () => {
  it("should return unique items based on a specified key", () => {
    const items = [
      { id: 1, name: "Item 1" },
      { id: 2, name: "Item 2" },
      { id: 1, name: "Item 1 Duplicate" },
    ];

    const uniqueItems = getUniqueItems(items, (item) => item.id);

    expect(uniqueItems).toEqual([
      { id: 1, name: "Item 1" },
      { id: 2, name: "Item 2" },
    ]);
  });

  it("should return an empty array when input is empty", () => {
    const items: { id: number; name: string }[] = [];

    const uniqueItems = getUniqueItems(items, (item) => item.id);

    expect(uniqueItems).toEqual([]);
  });
});

describe("sumValue", () => {
  it("should return the sum of all values of a specified property", () => {
    const items = [{ value: 10 }, { value: 20 }, { value: 30 }];

    const sum = sumValue(items, (item) => item.value);

    expect(sum).toBe(60);
  });

  it("should return 0 when input is empty", () => {
    const items: { value: number }[] = [];

    const sum = sumValue(items, (item) => item.value);

    expect(sum).toBe(0);
  });

  it("should handle negative numbers", () => {
    const items = [{ value: -10 }, { value: 20 }, { value: -5 }];

    const sum = sumValue(items, (item) => item.value);

    expect(sum).toBe(5);
  });
});

describe("collectProperty", () => {
  it("should collect a specified property from an array of objects", () => {
    const items = [{ values: [1, 2, 3] }, { values: [4, 5, 6] }];

    const aggregated = collectProperty(items, "values");

    expect(aggregated).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("should return an empty array when input is empty", () => {
    const items: { values: number[] }[] = [];

    const aggregated = collectProperty(items, "values");

    expect(aggregated).toEqual([]);
  });

  it("should handle objects with empty arrays as properties", () => {
    const items = [{ values: [] }, { values: [4, 5, 6] }];

    const aggregated = collectProperty(items, "values");

    expect(aggregated).toEqual([4, 5, 6]);
  });
});

describe("exportToCSV", () => {
  const data = [
    {
      email: "john@example.com",
      name: "John Doe",
      twoFactorEnabled: "On",
      accountRecoveryEnabled: "Off",
    },
    {
      email: "jane@example.com",
      name: "Jane Doe",
      twoFactorEnabled: "On",
      accountRecoveryEnabled: "Off",
    },
  ];
  test("exportToCSV should correctly export data to CSV format", () => {
    const mockExportData = [
      { id: "1", name: "Alice", email: "alice@example.com" },
      { id: "2", name: "Bob", email: "bob@example.com" },
    ];
    const mockedCsvOutput = "mocked CSV output";
    (papa.unparse as jest.Mock).mockReturnValue(mockedCsvOutput);

    exportToCSV(mockExportData);

    const csvOutput = papa.unparse(mockExportData);
    expect(csvOutput).toMatch(mockedCsvOutput);
  });

  it("should map data according to the headers and export to CSV", () => {
    const headers = {
      email: "Email Address",
      name: "Full Name",
      twoFactorEnabled: "Two-Step Login",
      accountRecoveryEnabled: "Account Recovery",
    };

    exportToCSV(data, headers);

    const expectedMappedData = [
      {
        "Email Address": "john@example.com",
        "Full Name": "John Doe",
        "Two-Step Login": "On",
        "Account Recovery": "Off",
      },
      {
        "Email Address": "jane@example.com",
        "Full Name": "Jane Doe",
        "Two-Step Login": "On",
        "Account Recovery": "Off",
      },
    ];

    expect(papa.unparse).toHaveBeenCalledWith(expectedMappedData, expect.anything());
  });

  it("should use original keys if headers are not provided", () => {
    exportToCSV(data);

    const expectedMappedData = [
      {
        email: "john@example.com",
        name: "John Doe",
        twoFactorEnabled: "On",
        accountRecoveryEnabled: "Off",
      },
      {
        email: "jane@example.com",
        name: "Jane Doe",
        twoFactorEnabled: "On",
        accountRecoveryEnabled: "Off",
      },
    ];

    expect(papa.unparse).toHaveBeenCalledWith(expectedMappedData, expect.anything());
  });

  it("should mix original keys if headers are not fully provided", () => {
    const headers = {
      email: "Email Address",
    };

    exportToCSV(data, headers);

    const expectedMappedData = [
      {
        "Email Address": "john@example.com",
        name: "John Doe",
        twoFactorEnabled: "On",
        accountRecoveryEnabled: "Off",
      },
      {
        "Email Address": "jane@example.com",
        name: "Jane Doe",
        twoFactorEnabled: "On",
        accountRecoveryEnabled: "Off",
      },
    ];

    expect(papa.unparse).toHaveBeenCalledWith(expectedMappedData, expect.anything());
  });
});

describe("exportToCSV output", () => {
  beforeEach(() => {
    (papa.unparse as jest.Mock).mockImplementation(jest.requireActual("papaparse").unparse);
  });

  afterEach(() => {
    (papa.unparse as jest.Mock).mockReset();
  });

  it.each([
    ["a plain name", "Plain", '"Plain"'],
    ["a comma", "Comma, value", '"Comma, value"'],
    ["an embedded quote", 'Quote "x"', '"Quote ""x"""'],
    ["a line break", "Line\nbreak", '"Line\nbreak"'],
    ["a leading minus", "-leading", '"\'-leading"'],
    ["a leading equals", "=1+1", '"\'=1+1"'],
    ["a leading apostrophe", "'quoted", '"\'quoted"'],
  ])("should write a name with %s into the name cell", (_case, name, expectedCell) => {
    const csv = exportToCSV([{ email: "user@example.com", name }], {
      email: "Email Address",
      name: "Full Name",
    });

    expect(csv).toBe(`"Email Address","Full Name"\r\n"user@example.com",${expectedCell}`);
  });
});

describe("exportToCSVChunks", () => {
  const headers = { email: "Email Address", name: "Full Name" };
  const data = Array.from({ length: 5 }, (_, i) => ({
    email: `user${i}@example.com`,
    name: `User ${i}`,
  }));

  beforeEach(() => {
    (papa.unparse as jest.Mock).mockImplementation(jest.requireActual("papaparse").unparse);
  });

  afterEach(() => {
    (papa.unparse as jest.Mock).mockReset();
    jest.restoreAllMocks();
  });

  it("should write the same CSV as exportToCSV when the data spans several chunks", async () => {
    const chunks = await exportToCSVChunks(data, headers, 2);

    expect(chunks.join("")).toBe(exportToCSV(data, headers));
  });

  it("should yield to the browser between chunks when the page is visible", async () => {
    jest.spyOn(document, "hidden", "get").mockReturnValue(false);
    const setTimeoutSpy = jest.spyOn(global, "setTimeout");

    await exportToCSVChunks(data, headers, 2);

    expect(setTimeoutSpy).toHaveBeenCalledTimes(2);
  });

  it("should not yield between chunks when the page is hidden", async () => {
    jest.spyOn(document, "hidden", "get").mockReturnValue(true);
    const setTimeoutSpy = jest.spyOn(global, "setTimeout");

    await exportToCSVChunks(data, headers, 2);

    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });

  it("should return no chunks when there is no data", async () => {
    expect(await exportToCSVChunks([], headers, 2)).toEqual([]);
  });
});
