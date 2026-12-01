/**
 * Google Tag Manager, added only when the owner's settings name a container.
 * Without one, the page has no Google script and its security policy allows none.
 */

/** The two script elements Google gives to paste at the top of the head. */
export interface GoogleTag {
  src: string;
  script: string;
}

/** Google's install snippet for a container, as its own instructions show it. */
export function googleTag(containerId: string): GoogleTag {
  return {
    // The schema allows only capital letters, digits and a hyphen in the ID.
    src: `https://www.googletagmanager.com/gtm.js?id=${containerId}`,
    script:
      "window.dataLayer = window.dataLayer || [];function gtag(){dataLayer.push(arguments);}gtag('js', new Date());",
  };
}

/**
 * What the security policy then allows: Google's list for Analytics without
 * advertising features. Tags in the container that need anything else, such as
 * custom HTML or another company's script, stay blocked.
 * https://developers.google.com/tag-platform/security/guides/csp
 */
export const TAG_MANAGER_SOURCES = {
  script: ['https://www.googletagmanager.com'],
  image: ['https://www.googletagmanager.com', 'https://*.google-analytics.com'],
  connect: [
    'https://www.googletagmanager.com',
    'https://*.google-analytics.com',
    'https://*.google.com',
  ],
} as const;
