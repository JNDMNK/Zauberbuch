/**
 * Texte für Push-Benachrichtigungen (gleiche Vorlagen wie die Glocke in der App, {{platzhalter}} aus den Daten).
 * Beim Hinzufügen neuer Benachrichtigungsarten hier und in den Übersetzungen des Clients ergänzen.
 */
export const PUSH_TEMPLATES: Record<'de' | 'en', Record<string, string>> = {
  "de": {
    "backup_failed": "Die automatische Sicherung ist fehlgeschlagen: {{error}}",
    "backup_remote_failed": "Die externe Sicherung ist fehlgeschlagen: {{error}}",
    "admin_player_mode_off": "Admin „{{admin}}“ hat den Spielermodus der Kampfhilfe ausgeschaltet und sieht wieder alle Werte (auch verdeckte Monster).",
    "board_post": "{{author}} hat auf der Infotafel „{{story}}“ geschrieben: {{title}}",
    "admin_story_role_changed": "Admin „{{admin}}“ ist in „{{story}}“ nicht mehr als Spieler eingetragen und sieht dort wieder alle Werte (auch verdeckte Monster).",
    "item_received": "{{from}} hat dir den magischen Gegenstand „{{item}}“ gegeben ({{character}}, {{story}}).",
    "item_returned": "{{from}} hat „{{item}}“ an den DM zurückgegeben ({{character}}, {{story}}).",
    "item_revealed": "„{{unknown}}“ ist in Wahrheit: {{item}} ({{story}}).",
    "item_given": "{{from}} hat {{to}} „{{item}}“ übergeben.",
    "milestone_granted": "{{dm}} hat für „{{character}}“ den Meilenstein-Aufstieg auf Stufe {{level}} freigegeben.",
    "inspiration_granted": "{{dm}} gibt „{{character}}“ Inspiration ⭐ {{reason}}",
    "inspiration_removed": "{{dm}} hat die Inspiration von „{{character}}“ entfernt.",
    "npc_revealed": "Neuer NPC im Verzeichnis von „{{story}}“: {{npc}}",
    "quest_new": "Neue Quest in „{{story}}“: {{quest}}",
    "save_request": "Rettungswurf: {{ability}} SG {{dc}} {{label}} – jetzt würfeln",
    "effect_ended": "{{character}}: {{effects}} ist abgelaufen",
    "party_rest": "{{dm}} lässt die Gruppe lange rasten: „{{character}}“ ist erholt, Trefferpunkte und Zauberplätze sind wieder voll.",
    "quest_xp": "{{character}} erhält {{xp}} EP für „{{quest}}“",
    "quest_offer": "{{giver}} bietet dir eine Quest an: {{quest}}",
    "quest_offer_secret": "Geheimer Auftrag von {{giver}}: {{quest}}",
    "quest_board": "Das schwarze Brett „{{board}}“ ist offen",
    "quest_accepted": "{{name}} hat „{{quest}}“ angenommen",
    "quest_declined": "{{name}} hat „{{quest}}“ abgelehnt",
    "letter_given": "Post für {{character}}: „{{title}}“",
    "container_opened": "„{{name}}“ ist offen. Schau hinein und nimm dir, was du brauchst.",
    "loot_received": "{{dm}} hat „{{character}}“ Beute gegeben: {{list}}",
    "new_login": "Neue Anmeldung: {{device}} ({{time}}). Warst du das nicht? Gerät im Konto abmelden.",
    "xp_awarded": "{{dm}} hat „{{character}}“ {{xp}} EP gegeben ({{encounter}}, {{story}}).",
    "chat_mention": "{{author}} hat dich in „{{group}}“ erwähnt: {{text}}",
    "handout": "{{author}} zeigt euch ein Handout („{{story}}“): {{title}}",
    "session_poll": "{{author}} schlägt Termine vor („{{story}}“): {{title}} – bitte abstimmen",
    "session_scheduled": "Termin festgelegt („{{story}}“): {{title}} am {{when}}",
    "session_reminder": "Erinnerung: {{title}} („{{story}}“) am {{when}}",
    "series_reminder": "Morgen: {{title}} („{{story}}“), {{when}} – {{yes}} Zusagen, {{no}} Absagen",
    "series_cancelled": "Abgesagt: {{title}} („{{story}}“) am {{when}}",
    "series_restored": "Findet doch statt: {{title}} („{{story}}“) am {{when}}"
  },
  "en": {
    "backup_failed": "The automatic backup failed: {{error}}",
    "backup_remote_failed": "The external backup failed: {{error}}",
    "admin_player_mode_off": "Admin “{{admin}}” turned off combat player mode and can see all values again (including hidden monsters).",
    "board_post": "{{author}} posted on the info board “{{story}}”: {{title}}",
    "admin_story_role_changed": "Admin “{{admin}}” is no longer a player in “{{story}}” and can see all values there again (including hidden monsters).",
    "item_received": "{{from}} gave you the magic item “{{item}}” ({{character}}, {{story}}).",
    "item_returned": "{{from}} returned “{{item}}” to the DM ({{character}}, {{story}}).",
    "item_revealed": "“{{unknown}}” turns out to be: {{item}} ({{story}}).",
    "item_given": "{{from}} gave {{to}} “{{item}}”.",
    "milestone_granted": "{{dm}} granted “{{character}}” a milestone level up to level {{level}}.",
    "inspiration_granted": "{{dm}} grants “{{character}}” inspiration ⭐ {{reason}}",
    "inspiration_removed": "{{dm}} removed the inspiration of “{{character}}”.",
    "npc_revealed": "New NPC in the directory of “{{story}}”: {{npc}}",
    "quest_new": "New quest in “{{story}}”: {{quest}}",
    "save_request": "Saving throw: {{ability}} DC {{dc}} {{label}} – roll now",
    "effect_ended": "{{character}}: {{effects}} has ended",
    "party_rest": "{{dm}} gives the party a long rest: “{{character}}” has recovered, hit points and spell slots are full again.",
    "quest_xp": "{{character}} receives {{xp}} XP for “{{quest}}”",
    "quest_offer": "{{giver}} offers you a quest: {{quest}}",
    "quest_offer_secret": "Secret task from {{giver}}: {{quest}}",
    "quest_board": "The quest board “{{board}}” is open",
    "quest_accepted": "{{name}} accepted “{{quest}}”",
    "quest_declined": "{{name}} declined “{{quest}}”",
    "letter_given": "Mail for {{character}}: “{{title}}”",
    "container_opened": "“{{name}}” is open. Look inside and take what you need.",
    "loot_received": "{{dm}} gave “{{character}}” loot: {{list}}",
    "new_login": "New sign-in: {{device}} ({{time}}). Not you? Sign out the device in your account.",
    "xp_awarded": "{{dm}} gave “{{character}}” {{xp}} XP ({{encounter}}, {{story}}).",
    "chat_mention": "{{author}} mentioned you in “{{group}}”: {{text}}",
    "handout": "{{author}} shows you a handout (“{{story}}”): {{title}}",
    "session_poll": "{{author}} proposes dates (“{{story}}”): {{title}} – please vote",
    "session_scheduled": "Session scheduled (“{{story}}”): {{title}} on {{when}}",
    "session_reminder": "Reminder: {{title}} (“{{story}}”) on {{when}}",
    "series_reminder": "Tomorrow: {{title}} (“{{story}}”), {{when}} – {{yes}} yes, {{no}} no",
    "series_cancelled": "Cancelled: {{title}} (“{{story}}”) on {{when}}",
    "series_restored": "Back on: {{title}} (“{{story}}”) on {{when}}"
  }
};

export function pushText(type: string, data: Record<string, string>, lang: string): string {
  const t = PUSH_TEMPLATES[lang === 'en' ? 'en' : 'de'][type];
  if (!t) return data.title || data.story || type;
  return t.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => data[k] ?? '');
}
