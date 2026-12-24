import 'i18next';

// t() wird an Hilfsfunktionen weitergereicht, die Variablen optional übergeben – ohne die strenge Prüfung aus i18next 27
declare module 'i18next' {
  interface CustomTypeOptions {
    strictInterpolationChecks: false;
    returnEmptyString: true;
  }
}
