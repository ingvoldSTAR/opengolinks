import { test } from "node:test";
import assert from "node:assert/strict";
import { browserFromUserAgent, languageFromAcceptLanguage, osFromUserAgent } from "../src/lib/userAgent.ts";

const UA = {
  chromeMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  safariMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  safariIphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  chromeIphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1",
  chromeAndroid: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
  samsung: "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
  edgeWindows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
  firefoxLinux: "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0",
  operaWindows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 OPR/111.0.0.0",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0",
  chromeos: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
};

test("operating system: the specific name wins over the generic one in the same string", () => {
  assert.equal(osFromUserAgent(UA.chromeMac), "macOS");
  assert.equal(osFromUserAgent(UA.safariIphone), "iOS");
  assert.equal(osFromUserAgent(UA.chromeAndroid), "Android");
  assert.equal(osFromUserAgent(UA.edgeWindows), "Windows");
  assert.equal(osFromUserAgent(UA.firefoxLinux), "Linux");
  assert.equal(osFromUserAgent(UA.chromeos), "ChromeOS");
  assert.equal(osFromUserAgent("something else"), null);
  assert.equal(osFromUserAgent(null), null);
  assert.equal(osFromUserAgent(""), null);
});

test("browser: Chrome-based and Safari-based browsers are told apart", () => {
  assert.equal(browserFromUserAgent(UA.chromeMac), "Chrome");
  assert.equal(browserFromUserAgent(UA.safariMac), "Safari");
  assert.equal(browserFromUserAgent(UA.safariIphone), "Safari");
  assert.equal(browserFromUserAgent(UA.chromeIphone), "Chrome");
  assert.equal(browserFromUserAgent(UA.chromeAndroid), "Chrome");
  assert.equal(browserFromUserAgent(UA.samsung), "Samsung Internet");
  assert.equal(browserFromUserAgent(UA.edgeWindows), "Edge");
  assert.equal(browserFromUserAgent(UA.operaWindows), "Opera");
  assert.equal(browserFromUserAgent(UA.firefoxLinux), "Firefox");
  assert.equal(browserFromUserAgent(UA.instagram), "Facebook / Instagram app");
  assert.equal(browserFromUserAgent("curl/8.0"), null);
  assert.equal(browserFromUserAgent(undefined), null);
});

test("language: the first preferred language, code only, honouring q values", () => {
  assert.equal(languageFromAcceptLanguage("en-SG,en;q=0.9,zh;q=0.8"), "en");
  assert.equal(languageFromAcceptLanguage("zh-CN"), "zh");
  assert.equal(languageFromAcceptLanguage("fr;q=0.5, de;q=0.9"), "de");
  assert.equal(languageFromAcceptLanguage("*"), null);
  assert.equal(languageFromAcceptLanguage("en;q=0"), null);
  assert.equal(languageFromAcceptLanguage(""), null);
  assert.equal(languageFromAcceptLanguage(null), null);
  assert.equal(languageFromAcceptLanguage("<script>alert(1)</script>"), null);
  assert.equal(languageFromAcceptLanguage("EN-gb"), "en");
});
