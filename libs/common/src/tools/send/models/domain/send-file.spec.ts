import { SendFileData } from "../data/send-file.data";

import { SendFile } from "./send-file";

describe("SendFile", () => {
  let data: SendFileData;

  beforeEach(() => {
    data = {
      id: "id",
      size: "1100",
      sizeName: "1.1 KB",
      fileName: "encFileName",
    };
  });

  it("Convert from empty", () => {
    const data = new SendFileData();
    const sendFile = new SendFile(data);

    expect(sendFile).toEqual({
      fileName: null,
      id: null,
      size: undefined,
      sizeName: null,
    });
  });

  it("Convert", () => {
    const sendFile = new SendFile(data);

    expect(sendFile).toEqual({
      id: "id",
      size: "1100",
      sizeName: "1.1 KB",
      fileName: { encryptedString: "encFileName", encryptionType: 0 },
    });
  });
});
