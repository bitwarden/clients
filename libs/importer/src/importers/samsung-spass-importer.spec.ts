/**
 * This is a magic line that tricks Jest into adding subtle.crypto to the test environment.
 * @jest-environment node
 */
import { mock } from "jest-mock-extended";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { IdentityView } from "@bitwarden/common/vault/models/view/identity.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";

import { SamsungSpassImporter } from "./samsung-spass-importer";
import { data as samsungEncryptedData } from "./spec-data/samsung/samsung-data.spass";

interface ICipherData {
  title: string;
  data: string;
  password: string;
  expected: {
    number: number;
    success: boolean;
    view?: CipherView[];
  };
}

const CipherData: ICipherData[] = [
  {
    title: "should fail with incorrect password",
    data: samsungEncryptedData.data,
    password: "incorrectpassword",
    expected: {
      number: 0,
      success: false,
    },
  },
  {
    title: "should parse password",
    data: samsungEncryptedData.data,
    password: samsungEncryptedData.password,
    expected: {
      number: 7,
      success: true,
      view: [
        Object.assign(new CipherView(), {
          name: "example.com",
          login: Object.assign(new LoginView(), {
            username: "testuser",
            password: "password123",
            totp: null,
            uris: [
              Object.assign(new LoginUriView(), {
                uri: "https://example.com",
              }),
            ],
          }),
          type: 1,
        }),
        Object.assign(new CipherView(), {
          name: "github.com",
          login: Object.assign(new LoginView(), {
            username: "gituser",
            password: "gitpass456",
            totp: null,
            uris: [
              Object.assign(new LoginUriView(), {
                uri: "https://github.com",
              }),
            ],
          }),
          type: 1,
        }),
        Object.assign(new CipherView(), {
          name: "google.com",
          login: Object.assign(new LoginView(), {
            username: "myemail@gmail.com",
            password: "securepass789",
            totp: null,
            uris: [
              Object.assign(new LoginUriView(), {
                uri: "https://google.com",
              }),
            ],
          }),
          type: 1,
        }),
        Object.assign(new CipherView(), {
          name: "My Visa",
          login: null,
          type: 3,
          card: Object.assign(new CardView(), {
            cardholderName: "John Doe",
            number: "4111111111111111",
            expMonth: "12",
            expYear: "2026",
            code: "123",
          }),
        }),
        Object.assign(new CipherView(), {
          name: "John Doe",
          login: null,
          type: 4,
          identity: Object.assign(new IdentityView(), {
            _firstName: "John Doe",
            address1: "123 Main Street",
            city: "New York",
            postalCode: "10001",
            state: "",
            country: "US",
            phone: "",
            email: "",
          }),
        }),
        Object.assign(new CipherView(), {
          name: "My Secret Note",
          login: null,
          type: 2,
          notes: "This is a secret note content",
        }),
        Object.assign(new CipherView(), {
          name: "WiFi Password",
          login: null,
          type: 2,
          notes: "MyWiFiPassword123",
        }),
      ],
    },
  },
];

describe("Samsung Spass Importer", () => {
  CipherData.forEach((data) => {
    it(data.title, async () => {
      jest.useFakeTimers().setSystemTime(data.expected.view?.[0]?.creationDate);
      const importer = new SamsungSpassImporter(data.password, mock<LogService>());
      const result = await importer.parse(data.data);
      expect(result != null).toBe(true);
      expect(result.ciphers).toHaveLength(data.expected.number);
      expect(result.success).toBe(data.expected.success);

      for (const [index, cipher] of result.ciphers.entries()) {
        let property: keyof (typeof data.expected.view)[number];
        const expectedView = data.expected.view[index];
        for (property in expectedView) {
          // eslint-disable-next-line
          if (data.expected.view[index].hasOwnProperty(property)) {
            // eslint-disable-next-line
            expect(cipher.hasOwnProperty(property)).toBe(true);
            expect(cipher[property]).toEqual(expectedView[property]);
          }
        }
      }
    });
  });
});
