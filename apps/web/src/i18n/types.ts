import type {
  Discipline,
  Region,
  RegistrationStatus,
} from '@mynextrace/pipeline';

export interface SeriesInfo {
  label: string;
  full: string;
}

export type SourceTier =
  | 'automated'
  | 'manual-curated'
  | 'link-only'
  | 'excluded';

export interface AdminDictionary {
  meta: {
    title: string;
    description: string;
  };
  pageTitle: string;
  lede: string;
  auth: {
    title: string;
    lede: string;
    tokenLabel: string;
    tokenPlaceholder: string;
    tokenHint: string;
    storageLegend: string;
    storageLocal: string;
    storageSession: string;
    permissionsTitle: string;
    permissionContents: string;
    permissionIssues: string;
    permissionPrs: string;
    permissionNote: string;
    connect: string;
    connecting: string;
    tokenRequired: string;
  };
  workbench: {
    headPrefix: string;
    headLoading: string;
    refresh: string;
    refreshing: string;
    disconnect: string;
  };
  status: {
    connected: string;
    refreshed: string;
    disconnected: string;
    stagedAdd: string;
    stagedEditManual: string;
    stagedEditOverride: string;
    stagedDelete: string;
    stagedSuppress: string;
    stagedUnsuppress: string;
    opReverted: string;
    batchCleared: string;
    issueLinked: string;
    issueUnlinked: string;
    published: string;
    reloaded: string;
  };
  tabs: {
    label: string;
    races: string;
    issues: string;
    batch: string;
  };
  races: {
    searchLabel: string;
    searchPlaceholder: string;
    disciplineFilter: string;
    regionFilter: string;
    layerFilter: string;
    layerAll: string;
    layerManual: string;
    layerAutomated: string;
    layerOverridden: string;
    layerSuppressed: string;
    layerStaged: string;
    addRace: string;
    clearFilters: string;
    listLabel: string;
    count: string;
    emptyTitle: string;
    emptyBody: string;
    badges: {
      manual: string;
      automated: string;
      overridden: string;
      suppressed: string;
      staged: string;
    };
    actions: {
      edit: string;
      delete: string;
      suppress: string;
      unsuppress: string;
    };
  };
  issues: {
    loading: string;
    emptyTitle: string;
    emptyBody: string;
    errorTitle: string;
    retry: string;
    byAuthor: string;
    updated: string;
    previewTitle: string;
    previewEmpty: string;
    fieldName: string;
    fieldDiscipline: string;
    fieldDate: string;
    fieldRegion: string;
    fieldCity: string;
    fieldUrl: string;
    viewOnGitHub: string;
    draftRace: string;
    linkToBatch: string;
    linkedToBatch: string;
    unlinkFromBatch: string;
    detailsNoteTitle: string;
  };
  editor: {
    addTitle: string;
    editManualTitle: string;
    editOverrideTitle: string;
    draftTitle: string;
    sourceManual: string;
    sourceOverride: string;
    close: string;
    cancel: string;
    stage: string;
    sectionBasics: string;
    sectionSchedule: string;
    sectionSeries: string;
    sectionCategories: string;
    sectionRegistration: string;
    sectionLinks: string;
    idLabel: string;
    idHint: string;
    targetFileLabel: string;
    targetFileHint: string;
    nameEnLabel: string;
    nameZhLabel: string;
    disciplineLabel: string;
    regionLabel: string;
    countryCodeLabel: string;
    countryCodeHint: string;
    cityEnLabel: string;
    cityZhLabel: string;
    venueEnLabel: string;
    venueZhLabel: string;
    venueHint: string;
    startDateLabel: string;
    endDateLabel: string;
    customSeriesLabel: string;
    customSeriesPlaceholder: string;
    customSeriesHint: string;
    categoriesHint: string;
    categoryLabel: string;
    categoryNameEn: string;
    categoryNameZh: string;
    distanceKmLabel: string;
    elevationGainMLabel: string;
    addCategory: string;
    removeCategory: string;
    registrationStatusLabel: string;
    opensAtLabel: string;
    closesAtLabel: string;
    ballotOpensAtLabel: string;
    ballotClosesAtLabel: string;
    registrationUrlLabel: string;
    timestampPlaceholder: string;
    officialUrlLabel: string;
    officialUrlHint: string;
    aliasesLabel: string;
    aliasesHint: string;
    aliasesPlaceholder: string;
    linkedIssuesLabel: string;
    linkedIssuesHint: string;
    linkedIssuesPlaceholder: string;
    detailsNoteTitle: string;
    validationTitle: string;
    fieldErrors: {
      id: string;
      nameEn: string;
      nameZh: string;
      discipline: string;
      region: string;
      countryCode: string;
      cityEn: string;
      cityZh: string;
      venueEn: string;
      venueZh: string;
      startDate: string;
      endDate: string;
      endBeforeStart: string;
      series: string;
      categories: string;
      categoryNameEn: string;
      categoryNameZh: string;
      distanceKm: string;
      elevationGainM: string;
      registrationStatus: string;
      registrationTimestamp: string;
      registrationUrl: string;
      officialUrl: string;
      aliases: string;
      linkedIssues: string;
      targetFile: string;
      duplicateId: string;
      noChanges: string;
      general: string;
    };
  };
  batch: {
    emptyTitle: string;
    emptyBody: string;
    addRaceCta: string;
    operationsTitle: string;
    clearAll: string;
    actionLabels: {
      add: string;
      editManual: string;
      editOverride: string;
      deleteManual: string;
      suppress: string;
      unsuppress: string;
    };
    targetFile: string;
    revert: string;
    linkedIssuesTitle: string;
    linkedIssuesEmpty: string;
    issueInputLabel: string;
    issueInputPlaceholder: string;
    addIssue: string;
    invalidIssue: string;
    diffTitle: string;
    diffEmpty: string;
    diffLegendLabel: string;
    legendAdded: string;
    legendRemoved: string;
    legendContext: string;
    diffStatusModified: string;
    diffStatusAdded: string;
    diffError: string;
    publishTitle: string;
    commitLabel: string;
    commitHint: string;
    commitRequired: string;
    modeLegend: string;
    modeDirect: string;
    modeDirectHint: string;
    modePr: string;
    modePrHint: string;
    prTitleLabel: string;
    prTitlePlaceholder: string;
    prTitleHint: string;
    publish: string;
    publishing: string;
    steps: {
      checkingHead: string;
      creatingBlobs: string;
      creatingTree: string;
      creatingCommit: string;
      updatingRef: string;
      creatingBranch: string;
      openingPr: string;
    };
    errorTitle: string;
    conflictTitle: string;
    conflictBody: string;
    reloadRemote: string;
    reloading: string;
    successDirectTitle: string;
    successDirectBody: string;
    successPrTitle: string;
    successPrBody: string;
    viewCommit: string;
    viewPullRequest: string;
  };
  sticky: {
    opCount: string;
    issueCount: string;
    review: string;
  };
  errors: {
    unauthorized: string;
    forbidden: string;
    notFound: string;
    network: string;
    generic: string;
  };
}

export interface Dictionary {
  meta: {
    title: string;
    description: string;
  };
  header: {
    home: string;
    skipToMain: string;
    navLabel: string;
    sources: string;
    submitRace: string;
    languageLabel: string;
    switchToEnglish: string;
    switchToChinese: string;
    languageEnglishShort: string;
    languageChineseShort: string;
  };
  page: {
    title: string;
    lede: string;
  };
  filters: {
    formLabel: string;
    discipline: string;
    region: string;
    month: string;
    status: string;
    search: string;
    searchPlaceholder: string;
    all: string;
    allMonths: string;
    past: string;
    clear: string;
    activeLabel: string;
  };
  disciplines: Record<Discipline, string>;
  regions: Record<Region, string>;
  statuses: Record<RegistrationStatus, string>;
  series: Record<string, SeriesInfo>;
  race: {
    registration: string;
    categories: string;
    series: string;
    details: string;
    officialSite: string;
    opens: string;
    closes: string;
    ballot: string;
    ballotOpens: string;
    ballotCloses: string;
  };
  results: {
    count: string;
    listLabel: string;
  };
  empty: {
    title: string;
    body: string;
    clearAll: string;
  };
  detail: {
    breadcrumbLabel: string;
    backToDirectory: string;
    dateLabel: string;
    locationLabel: string;
    registrationTitle: string;
    timelineLabel: string;
    generalRegistration: string;
    notAnnounced: string;
    officialRegistration: string;
    officialWebsite: string;
    addToCalendar: string;
    calendarHint: string;
    categoriesTitle: string;
    categoryColumn: string;
    distanceColumn: string;
    elevationColumn: string;
    noCategories: string;
    provenanceTitle: string;
    sourcesLabel: string;
    lastVerifiedLabel: string;
    manualOverrideLabel: string;
    manualOverrideActive: string;
    manualOverrideInactive: string;
    reportCorrection: string;
    provenanceNote: string;
    complianceLink: string;
  };
  sources: {
    pageTitle: string;
    lede: string;
    architectureTitle: string;
    architectureLede: string;
    architecture: {
      automatedTitle: string;
      automatedBody: string;
      manualTitle: string;
      manualBadge: string;
      manualBody: string;
      canonicalTitle: string;
      canonicalBody: string;
    };
    policyTitle: string;
    policy: Array<{ title: string; body: string }>;
    tiersTitle: string;
    tiers: Record<SourceTier, string>;
    tableTitle: string;
    tableCaption: string;
    tableLastVerified: string;
    columns: {
      source: string;
      scope: string;
      tier: string;
      findings: string;
      rules: string;
    };
    contributeTitle: string;
    contributeBody: string;
    submitRace: string;
    sourcesDoc: string;
    contributingDoc: string;
  };
  footer: {
    tagline: string;
    navLabel: string;
    github: string;
    sources: string;
    submitRace: string;
  };
  admin: AdminDictionary;
}
