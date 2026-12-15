import { urlMethods } from "./urlMethods.js";

const methods = urlMethods(URL);
URL.parse ??= methods.parse;
URL.canParse ??= methods.canParse;
