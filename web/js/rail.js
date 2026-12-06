// Rozvržení lišt — od redesignu 12/2026 prázdné.
//
// Appka měla dvě plovoucí lišty po stranách mapy a tenhle modul je ve
// středních šířkách slučoval do jedné; na mobilu navíc vytahoval bouřkový
// banner nad dok radaru, protože karta s ním ležela až pod ovladači mapy.
//
// Teď je obsah v JEDNOM sloupci (#content) v každé šířce a na mobilu jde
// hned pod mapu a časový pás, banner je v něm první. Nic se nestěhuje.
// Export zůstává, ať se init v app.js nemusí přepisovat a test pořadí
// kroků sedí.

export function initRail() { /* záměrně prázdné, viz výš */ }
