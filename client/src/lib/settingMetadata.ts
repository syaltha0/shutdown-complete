import { useT } from './i18n';
import { useA } from './i18n-auth';
import { settingsGroupForSection } from './router';
import { FEATURES } from './model';

/** Where the device's reduce-motion switch is, for the system this browser runs on. */
function motionWhere(T: ReturnType<typeof useT>) {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const os = /iPhone|iPad|iPod/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : /Mac OS X/.test(ua) ? 'mac' : /Windows/.test(ua) ? 'windows' : null;
  return os ? T.motionWhere[os] : '';
}

export function pageViewMetadata(P: ReturnType<typeof useT>['personalize']['pageViews']) {
  const row = ([title, about]: readonly string[]) => ({ title, about, path: '/personalize' });
  return {
    's-view-day-notes': row(P.dayNotes),
    's-view-day-metrics': row(P.dayMetrics),
    's-view-week-notes': row(P.weekNotes),
    's-view-week-goals': row(P.weekGoals),
    's-view-month-notes': row(P.monthNotes),
    's-view-month-dates': row(P.monthDates),
    's-view-tasks-start': row(P.tasksStart),
    's-view-tasks-sort': row(P.tasksSort),
    's-view-tasks-done': row(P.tasksDone),
    's-view-focus-mode': row(P.focusMode),
    's-view-focus-history': row(P.focusHistory),
    's-view-habits-layout': row(P.habitLayout),
    's-view-habits-period': row(P.habitPeriod),
    's-view-projects-sort': row(P.projectSort),
  };
}

/** Shared title/description metadata used by both rows and the settings search. */
export function settingMetadata() {
  const T = useT(), A = useA(), W = T.settingsUi, N = T.notif, captureWords = T.quickCapture;
  return {
    ...pageViewMetadata(T.personalize.pageViews),
    's-text-size': { title: T.personalize.textSize, about: T.personalize.textSizeAbout, path: '/personalize' },
    's-density': { title: T.personalize.density, about: T.personalize.densityAbout, path: '/personalize' },
    's-accent': { title: T.personalize.accent, about: T.personalize.accentAbout, path: '/personalize' },
    's-rail-labels': { title: T.personalize.railLabels, about: T.personalize.railLabelsAbout, path: '/personalize' },
    's-rail': { title: T.personalize.rail, about: T.personalize.railAbout, path: '/personalize' },
    's-phone-tabs': { title: T.personalize.phone, about: T.personalize.phoneAbout, path: '/personalize' },
    's-cal': { title: T.calTitle, about: W.calAbout, path: '/settings/calendars' },
    's-hours': { title: T.workday, about: W.hoursAbout, path: '/personalize' },
    's-server': { title: A.signupMode, about: A.modeAbout.open, path: '/settings/server' },
    's-pw': { title: A.policyTitle, about: A.policyNote.strong, path: '/settings/server' },
    's-users': { title: W.usersTitle, about: W.usersAbout, path: '/settings/server' },
    's-push': { title: W.pushTitle, about: W.pushOff, path: '/settings/focus' },
    's-notif-morning': { title: W.morningTitle, about: N.morning, path: '/settings/focus' },
    's-notif-evening': { title: W.eveningTitle, about: N.evening, path: '/settings/focus' },
    'a-email': { title: W.emailTitle, about: W.emailAbout, path: '/settings/account' },
    'a-pk': { title: T.passkeys.title, about: A.passkeysAbout, path: '/settings/account' },
    'a-2fa': { title: A.twoStep, about: W.twoStepAbout, path: '/settings/account' },
    'a-sessions': { title: A.sessions, about: A.sessionsAbout, path: '/settings/account' },
    's-task-settings': { title: T.settingsSuggestions.tasks, about: T.settingsSuggestions.tasksAbout, path: '/settings/' + settingsGroupForSection('s-task-settings') },
    's-lang': { title: T.language, about: T.languageAbout, path: '/personalize' },
    's-colour': { title: T.themeLabel, about: T.appearanceAbout, path: '/personalize' },
    's-motion': { title: T.motionLabel, about: [T.motionAbout, motionWhere(T)].filter(Boolean).join(' '), path: '/personalize' },
    's-capture': { title: captureWords.preference, about: T.captureAbout, path: '/personalize' },
    's-features': { title: T.featuresTitle, about: [W.featuresAbout, ...FEATURES.map((f) => T.featureNames[f][0])].join(' '), path: '/personalize' },
    's-start-screen': { title: T.startScreen, about: T.settingDescriptions.startScreen, path: '/personalize' },
    's-date-format': { title: T.researchSettings.date, about: T.researchSettings.dateAbout, path: '/personalize' },
    's-time-format': { title: T.timeFormatTitle, about: T.timeFormatAbout, path: '/personalize' },
    's-zone-warning': { title: T.researchSettings.zone, about: T.researchSettings.zoneAbout, path: '/settings/' + settingsGroupForSection('s-zone-warning') },
    's-spellcheck': { title: T.researchSettings.spell, about: T.researchSettings.spellAbout, path: '/settings/' + settingsGroupForSection('s-spellcheck') },
    's-workload': { title: T.researchSettings.workload, about: T.researchSettings.workloadAbout, path: '/settings/' + settingsGroupForSection('s-workload') },
    's-workload-reserve': { title: T.forecast.reserve, about: T.forecast.reserveAbout, path: '/settings/' + settingsGroupForSection('s-workload-reserve') },
    's-block-length': { title: T.blockLength, about: T.settingDescriptions.blockLength, path: '/personalize' },
    's-appointment-buffer': { title: T.appointmentBuffer, about: T.settingDescriptions.appointmentBuffer, path: '/settings/day' },
    's-week-start': { title: T.firstDayOfWeek, about: T.settingDescriptions.weekStart, path: '/personalize' },
    's-work-days': { title: W.workDaysTitle, about: W.workDaysAbout, path: '/settings/' + settingsGroupForSection('s-work-days') },
    's-review-day': { title: T.reviewDayTitle, about: T.reviewDayAbout, path: '/settings/' + settingsGroupForSection('s-review-day') },
    's-weekly-mail': { title: T.review.mailMe, about: T.reviewDayAbout, path: '/settings/' + settingsGroupForSection('s-weekly-mail') },
    's-daystart-title': { title: T.dayStartsAt, about: T.dayStartAbout, path: '/settings/' + settingsGroupForSection('s-daystart-title') },
    's-carry': { title: T.carryTitle, about: W.carryAbout, path: '/personalize' },
    's-unified': { title: T.unifiedTasks, about: W.unifiedAbout, path: '/personalize' },
    's-focus-durations': { title: T.settingsSuggestions.focus, about: T.settingsSuggestions.focusAbout, path: '/settings/' + settingsGroupForSection('s-focus-durations') },
    's-remind': { title: T.remindTitle, about: W.remindAbout, path: '/settings/' + settingsGroupForSection('s-remind') },
    's-quiet': { title: T.quietHours, about: T.settingDescriptions.quietHours, path: '/settings/' + settingsGroupForSection('s-quiet') },
    's-quiet-closed': { title: T.quietAfterShutdown, about: T.settingDescriptions.quietAfterShutdown, path: '/settings/' + settingsGroupForSection('s-quiet-closed') },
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
