import { useT } from './i18n';
import { useA } from './i18n-auth';
import { settingsGroupForSection } from './router';

/** Shared title/description metadata used by both rows and the settings search. */
export function settingMetadata() {
  const T = useT(), A = useA(), W = T.settingsUi, N = T.notif, captureWords = T.quickCapture;
  return {
    's-task-settings': { title: T.settingsSuggestions.tasks, about: T.settingsSuggestions.tasksAbout, path: '/settings/' + settingsGroupForSection('s-task-settings') },
    's-lang': { title: T.language, about: T.languageAbout, path: '/settings/' + settingsGroupForSection('s-lang') },
    's-colour': { title: T.themeLabel, about: T.appearanceAbout, path: '/settings/' + settingsGroupForSection('s-colour') },
    's-motion': { title: T.motionLabel, about: T.motionAbout, path: '/settings/' + settingsGroupForSection('s-motion') },
    's-capture': { title: captureWords.preference, about: T.captureAbout, path: '/settings/' + settingsGroupForSection('s-capture') },
    's-features': { title: T.featuresTitle, about: W.featuresAbout, path: '/settings/' + settingsGroupForSection('s-features') },
    's-start-screen': { title: T.startScreen, about: T.settingDescriptions.startScreen, path: '/settings/' + settingsGroupForSection('s-start-screen') },
    's-date-format': { title: T.researchSettings.date, about: T.researchSettings.dateAbout, path: '/settings/' + settingsGroupForSection('s-date-format') },
    's-time-format': { title: T.timeFormatTitle, about: T.timeFormatAbout, path: '/settings/' + settingsGroupForSection('s-time-format') },
    's-zone-warning': { title: T.researchSettings.zone, about: T.researchSettings.zoneAbout, path: '/settings/' + settingsGroupForSection('s-zone-warning') },
    's-spellcheck': { title: T.researchSettings.spell, about: T.researchSettings.spellAbout, path: '/settings/' + settingsGroupForSection('s-spellcheck') },
    's-workload': { title: T.researchSettings.workload, about: T.researchSettings.workloadAbout, path: '/settings/' + settingsGroupForSection('s-workload') },
    's-block-length': { title: T.blockLength, about: T.settingDescriptions.blockLength, path: '/settings/' + settingsGroupForSection('s-block-length') },
    's-week-start': { title: T.firstDayOfWeek, about: T.settingDescriptions.weekStart, path: '/settings/' + settingsGroupForSection('s-week-start') },
    's-work-days': { title: W.workDaysTitle, about: W.workDaysAbout, path: '/settings/' + settingsGroupForSection('s-work-days') },
    's-review-day': { title: T.reviewDayTitle, about: T.reviewDayAbout, path: '/settings/' + settingsGroupForSection('s-review-day') },
    's-weekly-mail': { title: T.review.mailMe, about: T.reviewDayAbout, path: '/settings/' + settingsGroupForSection('s-weekly-mail') },
    's-daystart-title': { title: T.dayStartsAt, about: T.dayStartAbout, path: '/settings/' + settingsGroupForSection('s-daystart-title') },
    's-carry': { title: T.carryTitle, about: W.carryAbout, path: '/settings/' + settingsGroupForSection('s-carry') },
    's-unified': { title: T.unifiedTasks, about: W.unifiedAbout, path: '/settings/' + settingsGroupForSection('s-unified') },
    's-focus-durations': { title: T.settingsSuggestions.focus, about: T.settingsSuggestions.focusAbout, path: '/settings/' + settingsGroupForSection('s-focus-durations') },
    's-remind': { title: T.remindTitle, about: W.remindAbout, path: '/settings/' + settingsGroupForSection('s-remind') },
    's-quiet': { title: T.quietHours, about: T.settingDescriptions.quietHours, path: '/settings/' + settingsGroupForSection('s-quiet') },
    's-reset-settings': { title: T.settingsSuggestions.reset, about: T.settingsSuggestions.resetAbout, path: '/settings/' + settingsGroupForSection('s-reset-settings') },
    's-getting-started': { title: T.gettingStarted, about: T.tourAbout, path: '/settings/' + settingsGroupForSection('s-getting-started') },
    's-keys': { title: W.keysTitle, about: T.keysHint, path: '/settings/' + settingsGroupForSection('s-keys') },
    's-about': { title: A.source, about: A.sourceAbout, path: '/settings/' + settingsGroupForSection('s-about') },
    's-sched': { title: T.scheduleTitle, about: W.scheduleAbout, path: '/settings/' + settingsGroupForSection('s-sched') },
    's-download': { title: W.downloadTitle, about: W.downloadAbout, path: '/settings/' + settingsGroupForSection('s-download') },
    's-import': { title: W.importTitle, about: W.importAbout, path: '/settings/' + settingsGroupForSection('s-import') },
    'a-account': { title: W.nameTitle, about: W.nameAbout, path: '/settings/account' },
    'a-signout': { title: A.signOutHere, about: W.signOutAbout, path: '/settings/account' },
    'a-pw': { title: A.changePassword, about: W.passwordAbout, path: '/settings/account' },
    'a-del': { title: A.deleteTitle, about: W.deleteAbout, path: '/settings/account' },
    's-note': { title: A.noteTitle, about: A.noteAbout, path: '/settings/server' },
    's-domains-row': { title: W.domainsTitle, about: A.domainsAbout, path: '/settings/server' },
    's-invites': { title: A.invitesTitle, about: A.invitesAbout, path: '/settings/server' },
    's-announcement': { title: T.announcement.title, about: T.announcement.about, path: '/settings/server' },
    's-notif-focus': { title: W.focusEndsTitle, about: N.focusEnds, path: '/settings/focus' },
  };
}
