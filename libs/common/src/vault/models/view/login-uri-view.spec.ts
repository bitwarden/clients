import { mock } from "jest-mock-extended";

import { LoginUriView as SdkLoginUriView, UriMatchType } from "@bitwarden/sdk-internal";

import { UriMatchStrategy, UriMatchStrategySetting } from "../../../models/domain/domain-service";
import { Utils } from "../../../platform/misc/utils";
import { BoundedRegexMatcher, NO_REGEX_MATCHES } from "../../utils/bounded-regex-matcher";

import { LoginUriView } from "./login-uri.view";

const testData = [
  {
    match: UriMatchStrategy.Host,
    uri: "http://example.com/login",
    expected: "http://example.com/login",
  },
  {
    match: UriMatchStrategy.Host,
    uri: "bitwarden.com",
    expected: "http://bitwarden.com",
  },
  {
    match: UriMatchStrategy.Host,
    uri: "bitwarden.de",
    expected: "http://bitwarden.de",
  },
  {
    match: UriMatchStrategy.Host,
    uri: "bitwarden.br",
    expected: "http://bitwarden.br",
  },
];

const exampleUris = {
  standard: "https://www.exampleapp.com.au:4000/userauth/login.html",
  standardRegex: "https://www.exampleapp.com.au:[0-9]*/[A-Za-z]+/login.html",
  standardNotMatching: "https://www.exampleapp.com.au:4000/userauth123/login.html",
  subdomain: "https://www.auth.exampleapp.com.au",
  differentDomain: "https://www.exampleapp.co.uk/subpage",
  differentHost: "https://www.exampleapp.com.au/userauth/login.html",
  equivalentDomains: () =>
    new Set(["exampleapp.com.au", "exampleapp.com", "exampleapp.co.uk", "example.com"]),
  noEquivalentDomains: () => new Set<string>(),
};

// IANA reserved internationalized domain names (https://www.iana.org/domains/reserved),
// paired with their punycode equivalents.
const idnTestDomains = [
  {
    script: "Arabic Arabic",
    unicode: "https://www.إختبار.com",
    punycode: "https://www.xn--kgbechtv.com",
  },
  {
    script: "Persian Arabic",
    unicode: "https://www.آزمایشی.com",
    punycode: "https://www.xn--hgbk6aj7f53bba.com",
  },
  {
    script: "Chinese Han (Simplified variant)",
    unicode: "https://www.测试.com",
    punycode: "https://www.xn--0zwm56d.com",
  },
  {
    script: "Chinese Han (Traditional variant)",
    unicode: "https://www.測試.com",
    punycode: "https://www.xn--g6w251d.com",
  },
  {
    script: "Russian Cyrillic",
    unicode: "https://www.испытание.com",
    punycode: "https://www.xn--80akhbyknj4f.com",
  },
  {
    script: "Hindi Devanagari (Nagari)",
    unicode: "https://www.परीक्षा.com",
    punycode: "https://www.xn--11b5bs3a9aj6g.com",
  },
  {
    script: "Greek, Modern (1453-) Greek",
    unicode: "https://www.δοκιμή.com",
    punycode: "https://www.xn--jxalpdlp.com",
  },
  {
    script: "Korean Hangul (Hangŭl, Hangeul)",
    unicode: "https://www.테스트.com",
    punycode: "https://www.xn--9t4b11yi5a.com",
  },
  {
    script: "Yiddish Hebrew",
    unicode: "https://www.טעסט.com",
    punycode: "https://www.xn--deba0ad.com",
  },
  {
    script: "Japanese Katakana",
    unicode: "https://www.テスト.com",
    punycode: "https://www.xn--zckzah.com",
  },
  {
    script: "Tamil Tamil",
    unicode: "https://www.பரிட்சை.com",
    punycode: "https://www.xn--hlcj6aya9esc7a.com",
  },
];

describe("LoginUriView", () => {
  it("isWebsite() given an invalid domain should return false", async () => {
    const uri = new LoginUriView();
    Object.assign(uri, { match: UriMatchStrategy.Host, uri: "bit!:_&ward.com" });
    expect(uri.isWebsite).toBe(false);
  });

  testData.forEach((data) => {
    it(`isWebsite() given ${data.uri} should return true`, async () => {
      const uri = new LoginUriView();
      Object.assign(uri, { match: data.match, uri: data.uri });
      expect(uri.isWebsite).toBe(true);
    });

    it(`launchUri() given ${data.uri} should return ${data.expected}`, async () => {
      const uri = new LoginUriView();
      Object.assign(uri, { match: data.match, uri: data.uri });
      expect(uri.launchUri).toBe(data.expected);
    });

    it(`canLaunch() given ${data.uri} should return true`, async () => {
      const uri = new LoginUriView();
      Object.assign(uri, { match: data.match, uri: data.uri });
      expect(uri.canLaunch).toBe(true);
    });
  });

  it(`canLaunch should return false when MatchDetection is set to Regex`, async () => {
    const uri = new LoginUriView();
    Object.assign(uri, { match: UriMatchStrategy.RegularExpression, uri: "bitwarden.com" });
    expect(uri.canLaunch).toBe(false);
  });

  it(`canLaunch() should return false when the given protocol does not match CanLaunchWhiteList`, async () => {
    const uri = new LoginUriView();
    Object.assign(uri, { match: UriMatchStrategy.Host, uri: "someprotocol://bitwarden.com" });
    expect(uri.canLaunch).toBe(false);
  });

  describe("uri matching", () => {
    describe("using domain matching", () => {
      it("matches the same domain", () => {
        const uri = uriFactory(UriMatchStrategy.Domain, exampleUris.standard);
        const actual = uri.matchesUri(
          exampleUris.subdomain,
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(true);
      });

      it("matches equivalent domains", () => {
        const uri = uriFactory(UriMatchStrategy.Domain, exampleUris.standard);
        const actual = uri.matchesUri(
          exampleUris.differentDomain,
          exampleUris.equivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(true);
      });

      it("does not match a different domain", () => {
        const uri = uriFactory(UriMatchStrategy.Domain, exampleUris.standard);
        const actual = uri.matchesUri(
          exampleUris.differentDomain,
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(false);
      });

      // Internationalized domain names (IDN): a saved URI and the target URI may
      // express the same registrable domain in either unicode or punycode form.
      describe.each(idnTestDomains)("$script IDN domains", ({ unicode, punycode }) => {
        it("matches a saved unicode domain against a punycode target", () => {
          const uri = uriFactory(UriMatchStrategy.Domain, unicode);
          expect(
            uri.matchesUri(punycode, exampleUris.noEquivalentDomains(), NO_REGEX_MATCHES),
          ).toBe(true);
        });

        it("matches a saved punycode domain against a unicode target", () => {
          const uri = uriFactory(UriMatchStrategy.Domain, punycode);
          expect(uri.matchesUri(unicode, exampleUris.noEquivalentDomains(), NO_REGEX_MATCHES)).toBe(
            true,
          );
        });

        it("matches a saved unicode domain against a unicode target", () => {
          const uri = uriFactory(UriMatchStrategy.Domain, unicode);
          expect(uri.matchesUri(unicode, exampleUris.noEquivalentDomains(), NO_REGEX_MATCHES)).toBe(
            true,
          );
        });

        it("matches a saved punycode domain against a punycode target", () => {
          const uri = uriFactory(UriMatchStrategy.Domain, punycode);
          expect(
            uri.matchesUri(punycode, exampleUris.noEquivalentDomains(), NO_REGEX_MATCHES),
          ).toBe(true);
        });
      });

      it("matches IDN domains across subdomains", () => {
        // Chinese Han (Simplified): www.测试.com and login.xn--0zwm56d.com share a domain.
        const uri = uriFactory(UriMatchStrategy.Domain, "https://www.测试.com");
        const actual = uri.matchesUri(
          "https://login.xn--0zwm56d.com",
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(true);
      });

      it("does not match different IDN domains", () => {
        // Arabic إختبار.com should not match Chinese 测试.com (xn--0zwm56d.com).
        const uri = uriFactory(UriMatchStrategy.Domain, "https://www.إختبار.com");
        const actual = uri.matchesUri(
          "https://www.xn--0zwm56d.com",
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(false);
      });

      // Actual integration test with the real blacklist, not ideal
      it("does not match domains that are blacklisted", () => {
        const googleEquivalentDomains = new Set(["google.com", "script.google.com"]);
        const uri = uriFactory(UriMatchStrategy.Domain, "google.com");

        const actual = uri.matchesUri(
          "script.google.com",
          googleEquivalentDomains,
          NO_REGEX_MATCHES,
        );

        expect(actual).toBe(false);
      });

      it("overrides Never match strategy with Domain when parameter is set", () => {
        const loginUri = new LoginUriView();
        loginUri.uri = "https://example.org";
        loginUri.match = UriMatchStrategy.Never;

        expect(
          loginUri.matchesUri("https://example.org", new Set(), NO_REGEX_MATCHES, undefined, true),
        ).toBe(true);
        expect(
          loginUri.matchesUri("https://example.org", new Set(), NO_REGEX_MATCHES, undefined),
        ).toBe(false);
      });

      it("overrides Never match strategy when passed in as default strategy", () => {
        const loginUriNoMatch = new LoginUriView();
        loginUriNoMatch.uri = "https://example.org";

        expect(
          loginUriNoMatch.matchesUri(
            "https://example.org",
            new Set(),
            NO_REGEX_MATCHES,
            UriMatchStrategy.Never,
            true,
          ),
        ).toBe(true);

        expect(
          loginUriNoMatch.matchesUri(
            "https://example.org",
            new Set(),
            NO_REGEX_MATCHES,
            UriMatchStrategy.Never,
          ),
        ).toBe(false);
      });
    });

    describe("using host matching", () => {
      it("matches the same host", () => {
        const uri = uriFactory(UriMatchStrategy.Host, Utils.getHost(exampleUris.standard));
        const actual = uri.matchesUri(
          exampleUris.standard,
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(true);
      });

      it("does not match a different host", () => {
        const uri = uriFactory(UriMatchStrategy.Host, Utils.getHost(exampleUris.differentDomain));
        const actual = uri.matchesUri(
          exampleUris.standard,
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(false);
      });
    });

    describe("using exact matching", () => {
      it("matches if both uris are the same", () => {
        const uri = uriFactory(UriMatchStrategy.Exact, exampleUris.standard);
        const actual = uri.matchesUri(
          exampleUris.standard,
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(true);
      });

      it("does not match if the uris are different", () => {
        const uri = uriFactory(UriMatchStrategy.Exact, exampleUris.standard);
        const actual = uri.matchesUri(
          exampleUris.standard + "#",
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(false);
      });
    });

    describe("using startsWith matching", () => {
      it("matches if the target URI starts with the saved URI", () => {
        const uri = uriFactory(UriMatchStrategy.StartsWith, exampleUris.standard);
        const actual = uri.matchesUri(
          exampleUris.standard + "#bookmark",
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(true);
      });

      it("does not match if the start of the uri is not the same", () => {
        const uri = uriFactory(UriMatchStrategy.StartsWith, exampleUris.standard);
        const actual = uri.matchesUri(
          exampleUris.standard.slice(1),
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(false);
      });
    });

    describe("using regular expression matching", () => {
      const regexMatcher = mock<BoundedRegexMatcher>();

      beforeEach(() => {
        regexMatcher.matches.mockReset();
      });

      it("evaluates the saved URI as the pattern with the regex matcher", () => {
        regexMatcher.matches.mockReturnValue(true);
        const uri = uriFactory(UriMatchStrategy.RegularExpression, "^https://.*\\.example\\.com/");

        const actual = uri.matchesUri(
          exampleUris.standard,
          exampleUris.noEquivalentDomains(),
          regexMatcher,
        );

        expect(actual).toBe(true);
        expect(regexMatcher.matches).toHaveBeenCalledWith(
          "^https://.*\\.example\\.com/",
          exampleUris.standard,
        );
      });

      it("does not match when the regex matcher does not match", () => {
        regexMatcher.matches.mockReturnValue(false);
        const uri = uriFactory(UriMatchStrategy.RegularExpression, exampleUris.standardNotMatching);

        const actual = uri.matchesUri(
          exampleUris.standard,
          exampleUris.noEquivalentDomains(),
          regexMatcher,
        );

        expect(actual).toBe(false);
      });

      it("never evaluates the pattern with RegExp", () => {
        const regExpSpy = jest.spyOn(global, "RegExp");
        const uri = uriFactory(UriMatchStrategy.RegularExpression, "^(.+)+#$");

        uri.matchesUri("a".repeat(30), exampleUris.noEquivalentDomains(), regexMatcher);

        expect(regExpSpy).not.toHaveBeenCalledWith("^(.+)+#$", expect.anything());
        regExpSpy.mockRestore();
      });

      it("does not match when regex matching is unavailable", () => {
        const uri = uriFactory(UriMatchStrategy.RegularExpression, ".*");

        const actual = uri.matchesUri(
          exampleUris.standard,
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );

        expect(actual).toBe(false);
      });

      it("does not use the regex matcher for other strategies", () => {
        const uri = uriFactory(UriMatchStrategy.Exact, exampleUris.standard);

        uri.matchesUri(exampleUris.standard, exampleUris.noEquivalentDomains(), regexMatcher);

        expect(regexMatcher.matches).not.toHaveBeenCalled();
      });
    });

    describe("using never matching", () => {
      it("does not match even if uris are identical", () => {
        const uri = uriFactory(UriMatchStrategy.Never, exampleUris.standard);
        const actual = uri.matchesUri(
          exampleUris.standard,
          exampleUris.noEquivalentDomains(),
          NO_REGEX_MATCHES,
        );
        expect(actual).toBe(false);
      });
    });
  });

  describe("fromSdkLoginUriView", () => {
    it("should return undefined when the input is null", () => {
      const result = LoginUriView.fromSdkLoginUriView(null as unknown as SdkLoginUriView);
      expect(result).toBeUndefined();
    });

    it("should create a LoginUriView from a SdkLoginUriView", () => {
      const sdkLoginUriView = {
        uri: "https://example.com",
        match: UriMatchType.Host,
      } as SdkLoginUriView;

      const loginUriView = LoginUriView.fromSdkLoginUriView(sdkLoginUriView);

      expect(loginUriView).toBeInstanceOf(LoginUriView);
      expect(loginUriView!.uri).toBe(sdkLoginUriView.uri);
      expect(loginUriView!.match).toBe(sdkLoginUriView.match);
    });
  });
});

function uriFactory(match: UriMatchStrategySetting, uri: string) {
  const loginUri = new LoginUriView();
  loginUri.match = match;
  loginUri.uri = uri;
  return loginUri;
}
