// Pure i18n logic (no DOM, no localStorage) — same core/DOM split as
// status-core.js/trial-core.js/revision-core.js, so the translation lookup
// and bilingual-content resolution are unit-testable without a browser.
// See i18n.js for the DOM-facing wrapper (localStorage, <html> dir/lang,
// the toggle widget) that candidate-app pages actually import.
//
// Chrome-only (spec-candidate-french-toggle.md): these keys cover UI labels,
// buttons, badges, hints, and error/success messages — never exam/track
// CONTENT, which stays whatever language it was authored in and is resolved
// separately by `resolveBilingual`.

export const DEFAULT_LANG = 'ar';

export const translations = {
  'common.retry': { ar: 'إعادة المحاولة', fr: 'Réessayer' },
  // -- common (reused across multiple pages) ------------------------------
  'common.signIn': { ar: 'تسجيل الدخول', fr: 'Connexion' },
  'common.signOut': { ar: 'تسجيل الخروج', fr: 'Déconnexion' },
  'common.phone': { ar: 'رقم الهاتف', fr: 'Numéro de téléphone' },
  'common.password': { ar: 'كلمة المرور', fr: 'Mot de passe' },
  'common.reload': { ar: 'إعادة تحميل الصفحة', fr: 'Recharger la page' },
  'common.loading': { ar: 'جارٍ التحميل…', fr: 'Chargement…' },
  'common.home': { ar: 'العودة إلى الصفحة الرئيسية', fr: "Retour à l'accueil" },
  'common.slowConnection': {
    ar: 'الاتصال بطيء والتحميل مستمر… يمكنك الانتظار أو إعادة تحميل الصفحة.',
    fr: 'La connexion est lente, le chargement continue… vous pouvez patienter ou recharger la page.',
  },
  'common.signInFirst': {
    ar: 'الرجاء تسجيل الدخول أولاً من الصفحة الرئيسية.',
    fr: "Veuillez d'abord vous connecter depuis la page d'accueil.",
  },
  'common.trackNotSpecified': {
    ar: 'لم يتم تحديد المسار. الرجاء العودة والمحاولة عبر رابط صحيح.',
    fr: 'Aucune filière indiquée. Veuillez revenir en arrière et réessayer avec un lien valide.',
  },
  'common.points': { ar: 'نقطة', fr: 'points' },
  'common.question': { ar: 'سؤال', fr: 'question' },
  'common.state.correct': { ar: 'صحيحة', fr: 'Correcte' },
  'common.state.partial': { ar: 'صحيحة جزئياً', fr: 'Partiellement correcte' },
  'common.state.incorrect': { ar: 'خطأ', fr: 'Incorrecte' },

  // -- index.html / status.js (candidate dashboard + sign-in) -------------
  'status.loadingFailed': {
    ar: 'تعذر إكمال التحميل حتى الآن. تحقق من اتصالك ثم أعد المحاولة.',
    fr: "Le chargement n'a pas pu aboutir. Vérifiez votre connexion puis réessayez.",
  },
  'status.trialHeroTitle': { ar: '🎯 جرّب مجاناً أولاً!', fr: '🎯 Essayez gratuitement d\'abord !' },
  'status.trialHeroBody': {
    ar: 'اختر تخصصك وجرّب محاكاة حقيقية لامتحانك — مجاناً وبدون تسجيل.',
    fr: 'Choisissez votre filière et essayez une vraie simulation de votre examen — gratuitement, sans inscription.',
  },
  'status.trialLoading': { ar: 'جارٍ تحميل التخصصات…', fr: 'Chargement des filières…' },
  'status.trialNoneAvailable': { ar: 'لا تتوفر تجربة مجانية حالياً', fr: "Aucun essai gratuit disponible pour le moment" },
  'status.haveAccount': { ar: 'أو سجّل الدخول إذا كان لديك حساب بالفعل:', fr: 'Ou connectez-vous si vous avez déjà un compte :' },
  'status.trialPlaceholder': { ar: 'اختر تخصصك', fr: 'Choisissez votre filière' },
  'status.whatsappHelp': {
    ar: 'ليس لديك حساب بعد؟ أو تحتاج مساعدة؟ تواصل معنا عبر واتساب',
    fr: "Vous n'avez pas encore de compte ? Besoin d'aide ? Contactez-nous sur WhatsApp",
  },
  'status.empty': { ar: 'لم تسجل اهتمامك بأي مسار بعد.', fr: "Vous n'êtes inscrit à aucune filière pour l'instant." },
  'status.noscript': {
    ar: 'فعّل JavaScript لتسجيل الدخول واستعمال المحاكاة.',
    fr: 'Activez JavaScript pour vous connecter et utiliser la simulation.',
  },
  'status.persistenceNotice': {
    ar: 'قد تحتاج لتسجيل الدخول من جديد كل مرة تفتح فيها هذا المتصفح. لا تستخدم هذا الخيار على جهاز تشاركه مع آخرين، ولا تُطلع أحداً على كلمة مرورك.',
    fr: 'Vous devrez peut-être vous reconnecter à chaque ouverture de ce navigateur. N\'utilisez pas cette option sur un appareil partagé, et ne communiquez votre mot de passe à personne.',
  },
  'status.signinError.badCredentials': { ar: 'رقم الهاتف أو كلمة المرور غير صحيحة.', fr: 'Numéro de téléphone ou mot de passe incorrect.' },
  'status.signinError.invalidPhone': { ar: 'الرجاء إدخال رقم هاتف صالح.', fr: 'Veuillez saisir un numéro de téléphone valide.' },
  'status.signinError.generic': { ar: 'تعذر تسجيل الدخول. الرجاء المحاولة مرة أخرى.', fr: 'Connexion impossible. Veuillez réessayer.' },
  'status.sessionSetupError': { ar: 'تعذر تأمين جلسة الحساب. تحقق من الاتصال ثم أعد المحاولة.', fr: 'Impossible de sécuriser la session du compte. Vérifiez la connexion puis réessayez.' },
  'status.sessionDisplaced': { ar: 'تم فتح الحساب على جهاز آخر. يمكنك تسجيل الدخول مجددًا هنا لنقل الحساب إلى هذا الجهاز.', fr: 'Le compte a été ouvert sur un autre appareil. Reconnectez-vous ici pour le transférer sur cet appareil.' },
  'status.chaptersHeading': { ar: 'محاور الامتحان', fr: "Chapitres de l'examen" },
  'status.historyHeading': { ar: 'المحاولات السابقة', fr: 'Tentatives précédentes' },
  'status.inProgressDetail': { ar: 'لديك امتحان جارٍ لم تُكمله بعد لهذا المسار.', fr: 'Vous avez un examen en cours non terminé pour cette filière.' },
  'status.resumeExam': { ar: 'متابعة الامتحان', fr: "Continuer l'examen" },
  'status.pendingBadge': { ar: 'لم يتم التفعيل بعد', fr: 'Pas encore activé' },
  'status.pendingDetail': {
    ar: 'لم يتم تفعيل حسابك بعد لهذا المسار. الرجاء التواصل مع الإدارة.',
    fr: "Votre compte n'a pas encore été activé pour cette filière. Veuillez contacter l'administration.",
  },
  'status.startExam': { ar: 'ابدأ الامتحان', fr: "Commencer l'examen" },
  'status.finalExam': { ar: 'الامتحان النهائي — 60 سؤالًا', fr: 'Examen final — 60 questions' },
  'status.finalExamHistoryLabel': { ar: 'امتحان نهائي — {{date}}', fr: 'Examen final — {{date}}' },
  'status.startTraining': { ar: 'ابدأ التدريب', fr: "Commencer l'entraînement" },
  'status.knowledgeCheck': { ar: 'اختبر فهمك', fr: 'Testez vos acquis' },
  'status.learningMaterials': { ar: 'مواد التعلم والتحضير', fr: "Ressources d'apprentissage" },
  'status.professionalPreparation': { ar: 'برنامج تحضير مهني', fr: 'Programme de préparation professionnelle' },
  'status.expiredBadge': { ar: 'انتهت الصلاحية', fr: 'Accès expiré' },
  'status.expiredDetail': {
    ar: 'انتهت صلاحية النافذة الزمنية للوصول بتاريخ {{date}}. لا يمكنك بدء محاولة جديدة لهذا المسار.',
    fr: "L'accès a expiré le {{date}}. Vous ne pouvez pas démarrer une nouvelle tentative pour cette filière.",
  },
  'status.exhaustedBadge': { ar: 'انتهت المحاولات', fr: 'Tentatives épuisées' },
  'status.exhaustedDetail': {
    ar: 'لقد استنفدت عدد المحاولات المتاحة لهذا المسار. لا يمكنك بدء محاولة جديدة، لكن يمكنك الاستمرار بالمراجعة الخاصة مجاناً.',
    fr: 'Vous avez épuisé le nombre de tentatives disponibles pour cette filière. Vous ne pouvez pas démarrer une nouvelle tentative, mais vous pouvez continuer la révision ciblée gratuitement.',
  },
  'status.reviewLink': { ar: 'مراجعة خاصة لمحور معيّن', fr: 'Révision ciblée par chapitre' },
  'status.revisionLink': { ar: 'ورقات المراجعة', fr: 'Fiches de révision' },
  'status.trackDetails': { ar: 'تفاصيل المسار', fr: 'Détails de la filière' },
  'status.mustBeOnline': { ar: 'اتصل بالإنترنت لتسجيل الدخول.', fr: 'Connectez-vous à Internet pour vous connecter.' },
  'status.confirmSwitchAccount': {
    ar: 'توجد إجابات لم تُرسل بعد لهذا الحساب. تسجيل الدخول بحساب آخر سيحذف هذه الإجابات المحفوظة على جهازك. هل تريد المتابعة؟',
    fr: "Des réponses n'ont pas encore été envoyées pour ce compte. Se connecter avec un autre compte supprimera ces réponses enregistrées sur cet appareil. Voulez-vous continuer ?",
  },
  'status.confirmSignOut': {
    ar: 'توجد إجابات لم تُرسل بعد. تسجيل الخروج سيحذف هذه الإجابات المحفوظة على جهازك. هل تريد المتابعة؟',
    fr: "Des réponses n'ont pas encore été envoyées. Se déconnecter supprimera ces réponses enregistrées sur cet appareil. Voulez-vous continuer ?",
  },
  'status.slowSessionCheck': { ar: 'ما زلنا نتحقق من جلسة الدخول. الاتصال قد يكون بطيئاً.', fr: 'Vérification de la session en cours. La connexion est peut-être lente.' },
  'status.continueTrial': { ar: 'متابعة التجربة المجانية', fr: "Continuer l'essai gratuit" },
  'status.offlineCannotStart': {
    ar: 'لا يوجد اتصال بالإنترنت الآن. يمكنك متابعة امتحان بدأته سابقاً، لكن لا يمكنك بدء امتحان جديد حتى يعود الاتصال.',
    fr: "Pas de connexion Internet pour le moment. Vous pouvez continuer un examen déjà commencé, mais vous ne pouvez pas en démarrer un nouveau tant que la connexion n'est pas rétablie.",
  },
  'status.loadActivationFailedPrefix': { ar: 'تعذر تحميل حالة التفعيل:', fr: "Impossible de charger l'état d'activation :" },
  'status.trialLinkLabel': { ar: 'تجربة مجانية — {{name}}', fr: 'Essai gratuit — {{name}}' },
  'status.sampleLinkLabel': { ar: '🎯 جرّب 3 أسئلة — {{name}}', fr: '🎯 Essayez 3 questions — {{name}}' },
  'status.fullTrialLinkLabel': { ar: 'أو جرّب امتحاناً تجريبياً كاملاً', fr: 'Ou essayez un examen d\'entraînement complet' },
  'status.sampleBudgetUsed': { ar: 'لقد جرّبت {{used}} من {{max}} تخصصات — جرّب المزيد!', fr: 'Vous avez essayé {{used}} filière(s) sur {{max}} — essayez-en d\'autres !' },
  'status.sampleBudgetExhausted': {
    ar: 'لقد جرّبت كل العيّنات المجانية المتاحة ({{max}}) — 🚀 اشترك الآن لتحصل على الوصول الكامل!',
    fr: 'Vous avez essayé tous les échantillons gratuits disponibles ({{max}}) — 🚀 Abonnez-vous maintenant pour un accès complet !',
  },
  'status.chapterReviewLabel': { ar: 'مراجعة: {{category}} — {{date}}', fr: 'Révision : {{category}} — {{date}}' },
  'status.validUntil': { ar: 'صالح حتى: {{date}}', fr: "Valide jusqu'au : {{date}}" },
  'status.creditsRemaining': { ar: 'عدد المحاولات المتبقية: {{count}}', fr: 'Tentatives restantes : {{count}}' },

  // -- exam.html / exam.js (exam-taking page) ------------------------------
  'exam.pageTitle': { ar: 'محاكاة الامتحان', fr: "Simulation de l'examen" },
  'exam.submitNow': { ar: 'تسجيل النتيجة الآن', fr: 'Enregistrer le résultat maintenant' },
  'exam.finish': { ar: 'إنهاء المحاولة', fr: 'Terminer la tentative' },
  'exam.confirmFinish': { ar: 'اضغط مرة أخرى للتأكيد', fr: 'Appuyez à nouveau pour confirmer' },
  'exam.finishing': { ar: 'جارٍ الإنهاء…', fr: 'Finalisation…' },
  'exam.retryFinish': { ar: 'إعادة محاولة الإنهاء', fr: 'Réessayer de terminer' },
  'exam.finishInFlight': {
    ar: 'طلب الإنهاء قيد الإرسال، ولا يمكن تعديل الإجابات الآن. اتصل بالإنترنت وحاول مرة أخرى.',
    fr: 'La demande de fin est en cours d\'envoi ; les réponses ne peuvent plus être modifiées. Connectez-vous à Internet et réessayez.',
  },
  'exam.saveAnswerFailed': { ar: 'تعذر حفظ الإجابة. الرجاء المحاولة مرة أخرى.', fr: "Impossible d'enregistrer la réponse. Veuillez réessayer." },
  'exam.slowLoad': {
    ar: 'الاتصال بطيء والتحميل مستمر… يمكنك الانتظار أو إعادة تحميل الصفحة.',
    fr: 'La connexion est lente, le chargement continue… vous pouvez patienter ou recharger la page.',
  },
  'exam.noValidLocalCopy': {
    ar: 'لا توجد نسخة صالحة لهذه المحاولة على هذا الجهاز. اتصل بالإنترنت لاستئنافها.',
    fr: "Aucune copie valide de cette tentative sur cet appareil. Connectez-vous à Internet pour la reprendre.",
  },
  'exam.pointsSuffix': { ar: '{{points}} نقطة', fr: '{{points}} points' },
  'exam.optionLetter': { ar: 'خيار {{letter}}', fr: 'Option {{letter}}' },
  'exam.mustBeOnline': { ar: 'اتصل بالإنترنت', fr: "Connectez-vous à Internet" },
  'exam.timeUpWhileAway': {
    ar: 'انتهت المهلة الزمنية المخصصة لهذا الامتحان أثناء غيابك عن الصفحة. لقد أجبتَ على {{answered}} من {{total}} سؤالاً. اضغط أدناه لتسجيل هذه الإجابات وعرض نتيجتك.',
    fr: "Le temps imparti pour cet examen a expiré pendant votre absence de la page. Vous avez répondu à {{answered}} question(s) sur {{total}}. Appuyez ci-dessous pour enregistrer ces réponses et voir votre résultat.",
  },
  'exam.startError.accessWindowExpired': {
    ar: 'انتهت صلاحية النافذة الزمنية للوصول إلى هذا المسار. لا يمكنك بدء محاولة جديدة.',
    fr: "L'accès à cette filière a expiré. Vous ne pouvez pas démarrer une nouvelle tentative.",
  },
  'exam.startError.noCredits': {
    ar: 'لقد استنفدت عدد المحاولات المتاحة لهذا المسار. لا يمكنك بدء محاولة جديدة.',
    fr: 'Vous avez épuisé le nombre de tentatives disponibles pour cette filière. Vous ne pouvez pas démarrer une nouvelle tentative.',
  },
  'exam.startError.notActive': { ar: 'حسابك غير مفعل لهذا المسار.', fr: "Votre compte n'est pas activé pour cette filière." },
  'exam.startError.trackNotFound': { ar: 'هذا المسار غير موجود.', fr: "Cette filière n'existe pas." },
  'exam.startError.invalidActivation': {
    ar: 'بيانات التفعيل الخاصة بحسابك غير صالحة. الرجاء التواصل مع الإدارة.',
    fr: "Les données d'activation de votre compte sont invalides. Veuillez contacter l'administration.",
  },
  'exam.startError.notReady': {
    ar: 'هذا المسار غير جاهز حالياً لبدء محاولة. الرجاء التواصل مع الإدارة.',
    fr: "Cette filière n'est pas encore prête pour démarrer une tentative. Veuillez contacter l'administration.",
  },
  'exam.startError.generic': { ar: 'تعذر بدء المحاولة. الرجاء المحاولة مرة أخرى لاحقاً.', fr: 'Impossible de démarrer la tentative. Veuillez réessayer plus tard.' },

  // -- trial.html / trial.js (free trial page) -----------------------------
  'trial.pageTitle': { ar: 'المحاكاة المجانية', fr: 'Simulation gratuite' },
  'trial.preparing': { ar: 'جارٍ التحضير…', fr: 'Préparation…' },
  'trial.lockTitle': { ar: 'انتهت تجربتك المجانية!', fr: 'Votre essai gratuit est terminé !' },
  'trial.lockTagline': { ar: 'مستقبلك يستحق أن تستعد له. 🎯', fr: 'Votre avenir mérite une vraie préparation. 🎯' },
  'trial.lockBody': {
    ar: 'انتهى وقت التجربة، لكن استعدادك لا يتوقف هنا. تدرّب مع MauriExam، راجع دروسك عبر ورقات المراجعة، واكتشف نقاط قوتك والموضوعات التي تحتاج إلى مراجعتها.',
    fr: "Le temps d'essai est terminé, mais votre préparation ne s'arrête pas là. Entraînez-vous avec MauriExam, révisez vos cours grâce aux fiches de révision, et découvrez vos points forts et les sujets à réviser.",
  },
  'trial.offerTitle': { ar: '🚀 الوصول الكامل', fr: '🚀 Accès complet' },
  'trial.offerBullet1': { ar: '🎯 60 سؤالاً في كل محاولة', fr: '🎯 60 questions par tentative' },
  'trial.offerBullet2': { ar: '📚 بنك أسئلة متنوع ومنظم', fr: '📚 Une banque de questions variée et organisée' },
  'trial.offerBullet3': { ar: '⏱️ محاكاة واقعية لأجواء الامتحان', fr: "⏱️ Une simulation fidèle des conditions de l'examen" },
  'trial.offerBullet4': { ar: '📊 نتيجة وتحليل لمستواك بعد إنهاء المحاولة', fr: '📊 Un résultat et une analyse de votre niveau après chaque tentative' },
  'trial.offerBullet5': { ar: '🎯 شرح الإجابات واكتشاف نقاط قوتك وضعفك', fr: '🎯 La correction détaillée et vos points forts/faibles' },
  'trial.offerBullet6': { ar: '📖 ورقات مراجعة ومراجعة خاصة لكل محور', fr: '📖 Fiches de révision et révision ciblée par chapitre' },
  'trial.offerPrice': { ar: '💰 الاشتراك بـ 500 أوقية جديدة فقط', fr: "💰 L'abonnement à seulement 500 MRU" },
  'trial.ctaText': {
    ar: 'لا تنتظر يوم الامتحان لتكتشف مستواك… استعد مع MauriExam!',
    fr: "N'attendez pas le jour de l'examen pour découvrir votre niveau… préparez-vous avec MauriExam !",
  },
  'trial.subscribeNow': { ar: 'اشترك الآن: 43043191', fr: 'Abonnez-vous maintenant : 43043191' },
  'trial.notAvailable': {
    ar: 'التجربة المجانية غير متاحة حالياً لهذا المسار. الرجاء المحاولة لاحقاً أو التواصل معنا عبر واتساب.',
    fr: "L'essai gratuit n'est pas disponible pour cette filière actuellement. Veuillez réessayer plus tard ou nous contacter sur WhatsApp.",
  },
  'trial.chooseFromHome': { ar: 'الرجاء العودة واختيار المسار من الصفحة الرئيسية.', fr: "Veuillez revenir en arrière et choisir la filière depuis la page d'accueil." },
  'trial.startFailed': { ar: 'تعذر بدء التجربة المجانية. الرجاء المحاولة مرة أخرى.', fr: "Impossible de démarrer l'essai gratuit. Veuillez réessayer." },
  'trial.alreadyUsed': { ar: 'لقد استخدمت تجربتك المجانية بالفعل.', fr: 'Vous avez déjà utilisé votre essai gratuit.' },
  'trial.answeredOf': { ar: 'لقد أجبت على {{answered}} من {{total}} سؤالاً.', fr: 'Vous avez répondu à {{answered}} question(s) sur {{total}}.' },
  'trial.simulationDash': { ar: 'المحاكاة المجانية — {{name}}', fr: 'Simulation gratuite — {{name}}' },
  'trial.slowPrepare': {
    ar: 'الاتصال بطيء والتحضير مستمر… يمكنك الانتظار أو إعادة تحميل الصفحة.',
    fr: 'La connexion est lente, la préparation continue… vous pouvez patienter ou recharger la page.',
  },

  // -- sample.html / sample.js (no-login, multi-specialty free sample —
  // spec-candidate-sample-mvp.md) ------------------------------------------
  'sample.pageTitle': { ar: 'عيّنة مجانية', fr: 'Échantillon gratuit' },
  'sample.preparing': { ar: 'جارٍ التحضير…', fr: 'Préparation…' },
  'sample.notAvailable': { ar: 'لا تتوفر عيّنة لهذا التخصص حالياً.', fr: "Aucun échantillon disponible pour cette filière actuellement." },
  'sample.finish': { ar: 'إنهاء العيّنة', fr: "Terminer l'échantillon" },
  'sample.progressLabel': { ar: 'أجبت على {{answered}} من {{total}} أسئلة', fr: 'Vous avez répondu à {{answered}} question(s) sur {{total}}' },
  'sample.lockTitle': { ar: '🎯 جرّبت شكل الامتحان!', fr: '🎯 Vous avez testé le format de l\'examen !' },
  'sample.lockBody': {
    ar: 'هذه لمحة سريعة فقط. جرّب تخصصات أخرى من الصفحة الرئيسية، أو خض تجربة مجانية كاملة (60 سؤالاً) لتكتشف مستواك الحقيقي.',
    fr: "Ceci n'était qu'un aperçu rapide. Essayez d'autres filières depuis la page d'accueil, ou lancez un essai gratuit complet (60 questions) pour découvrir votre vrai niveau.",
  },
  'sample.tryFullTrial': { ar: '🚀 جرّب الامتحان الكامل مجاناً', fr: "🚀 Essayez l'examen complet gratuitement" },

  // -- results.html / results.js (post-submission review) ------------------
  'results.pageTitle': { ar: 'تفاصيل المحاولة', fr: 'Détails de la tentative' },
  'results.pointsSuffix': { ar: '{{points}} نقطة', fr: '{{points}} points' },
  'results.questionNumber': { ar: 'السؤال {{number}}', fr: 'Question {{number}}' },
  'results.gradeLabel': { ar: 'الدرجة: ', fr: 'Note : ' },
  'results.feedback.correct': { ar: 'إجابتك صحيحة.', fr: 'Votre réponse est correcte.' },
  'results.feedback.partial': { ar: 'إجابتك صحيحة جزئياً.', fr: 'Votre réponse est partiellement correcte.' },
  'results.feedback.incorrect': { ar: 'إجابتك غير صحيحة.', fr: "Votre réponse n'est pas correcte." },
  'results.correctChosenCount': {
    ar: 'لقد حددتَ {{correct}} من {{total}} من الإجابات الصحيحة.',
    fr: 'Vous avez identifié {{correct}} réponse(s) correcte(s) sur {{total}}.',
  },
  'results.oneWrongAnswer': { ar: 'إجابة خاطئة واحدة', fr: 'une réponse incorrecte' },
  'results.nWrongAnswers': { ar: '{{count}} إجابات خاطئة', fr: '{{count}} réponses incorrectes' },
  'results.alsoWrongSuffix': { ar: ' كما اخترتَ {{wrong}}، وهذا ما خفّض درجتك.', fr: ' Vous avez aussi choisi {{wrong}}, ce qui a réduit votre note.' },
  'results.correctAnswersAre': { ar: 'الإجابات الصحيحة هي: {{answers}}', fr: 'Les réponses correctes sont : {{answers}}' },
  'results.attemptNotSpecified': { ar: 'لم يتم تحديد المحاولة. الرجاء العودة والمحاولة عبر رابط صحيح.', fr: 'Aucune tentative indiquée. Veuillez revenir en arrière et réessayer avec un lien valide.' },
  'results.slowLoad': {
    ar: 'الاتصال بطيء والتحميل مستمر… يمكنك الانتظار أو إعادة تحميل الصفحة.',
    fr: 'La connexion est lente, le chargement continue… vous pouvez patienter ou recharger la page.',
  },
  'results.attemptNotFound': { ar: 'هذه المحاولة غير موجودة.', fr: "Cette tentative n'existe pas." },
  'results.otherCandidate': { ar: 'لا يمكنك عرض نتيجة محاولة مترشح آخر.', fr: 'Vous ne pouvez pas consulter le résultat de la tentative d\'un autre candidat.' },
  'results.trialNotGraded': { ar: 'التصحيح غير متاح للتجربة المجانية.', fr: "La correction n'est pas disponible pour l'essai gratuit." },
  'results.loadFailed': { ar: 'تعذر تحميل نتيجة المحاولة. الرجاء المحاولة مرة أخرى لاحقاً.', fr: 'Impossible de charger le résultat de la tentative. Veuillez réessayer plus tard.' },
  'results.chapterReviewDash': { ar: '{{track}} — مراجعة خاصة: {{category}}', fr: '{{track}} — Révision ciblée : {{category}}' },
  'results.finalExamDash': { ar: '{{track}} — الامتحان النهائي', fr: '{{track}} — Examen final' },

  // -- review.html / review.js (chapter-focused free practice) -------------
  'review.pageTitle': { ar: 'مراجعة خاصة', fr: 'Révision ciblée' },
  'review.pickCategory': { ar: 'اختر المحور الذي تريد مراجعته:', fr: 'Choisissez le chapitre que vous voulez réviser :' },
  'review.questionCount': { ar: 'عدد الأسئلة:', fr: 'Nombre de questions :' },
  'review.start': { ar: 'ابدأ المراجعة', fr: 'Commencer la révision' },
  'review.finish': { ar: 'إنهاء المراجعة', fr: 'Terminer la révision' },
  'review.confirmFinish': { ar: 'اضغط مرة أخرى للتأكيد', fr: 'Appuyez à nouveau pour confirmer' },
  'review.finishing': { ar: 'جارٍ الإنهاء…', fr: 'Finalisation…' },
  'review.retryFinish': { ar: 'إعادة محاولة الإنهاء', fr: 'Réessayer de terminer' },
  'review.finishInFlight': {
    ar: 'طلب الإنهاء قيد الإرسال، ولا يمكن تعديل الإجابات الآن. اتصل بالإنترنت وحاول مرة أخرى.',
    fr: "La demande de fin est en cours d'envoi ; les réponses ne peuvent plus être modifiées. Connectez-vous à Internet et réessayez.",
  },
  'review.saveAnswerFailed': { ar: 'تعذر حفظ الإجابة. الرجاء المحاولة مرة أخرى.', fr: "Impossible d'enregistrer la réponse. Veuillez réessayer." },
  'review.allAvailable': { ar: 'كل الأسئلة المتاحة', fr: 'Toutes les questions disponibles' },
  'review.slowLoad': {
    ar: 'الاتصال بطيء والتحميل مستمر… يمكنك الانتظار أو إعادة تحميل الصفحة.',
    fr: 'La connexion est lente, le chargement continue… vous pouvez patienter ou recharger la page.',
  },
  'review.noValidLocalCopy': {
    ar: 'لا توجد نسخة صالحة لهذه المراجعة على هذا الجهاز. اتصل بالإنترنت لاستئنافها.',
    fr: 'Aucune copie valide de cette révision sur cet appareil. Connectez-vous à Internet pour la reprendre.',
  },
  'review.noCategoriesAvailable': { ar: 'لا توجد محاور متاحة للمراجعة في هذا المسار حالياً.', fr: "Aucun chapitre disponible pour la révision dans cette filière actuellement." },
  'review.loadCategoriesFailed': { ar: 'تعذر تحميل محاور هذا المسار. الرجاء المحاولة مرة أخرى لاحقاً.', fr: 'Impossible de charger les chapitres de cette filière. Veuillez réessayer plus tard.' },
  'review.offlineNoCategoriesView': { ar: 'اتصل بالإنترنت لعرض محاور المراجعة.', fr: 'Connectez-vous à Internet pour afficher les chapitres de révision.' },
  'review.questionCountLabel': { ar: '{{n}} سؤال', fr: '{{n}} question(s)' },
  'review.dashCategory': { ar: '{{track}} — مراجعة خاصة: {{category}}', fr: '{{track}} — Révision ciblée : {{category}}' },
  'review.dashPlain': { ar: '{{track}} — مراجعة خاصة', fr: '{{track}} — Révision ciblée' },
  'review.startError.accessWindowExpired': {
    ar: 'انتهت صلاحية النافذة الزمنية للوصول إلى هذا المسار. لا يمكنك بدء مراجعة جديدة.',
    fr: "L'accès à cette filière a expiré. Vous ne pouvez pas démarrer une nouvelle révision.",
  },
  'review.startError.notActive': { ar: 'حسابك غير مفعل لهذا المسار.', fr: "Votre compte n'est pas activé pour cette filière." },
  'review.startError.trackNotFound': { ar: 'هذا المسار غير موجود.', fr: "Cette filière n'existe pas." },
  'review.startError.invalidActivation': {
    ar: 'بيانات التفعيل الخاصة بحسابك غير صالحة. الرجاء التواصل مع الإدارة.',
    fr: "Les données d'activation de votre compte sont invalides. Veuillez contacter l'administration.",
  },
  'review.startError.countTooLow': { ar: 'الرجاء اختيار عدد أسئلة أكبر من صفر.', fr: 'Veuillez choisir un nombre de questions supérieur à zéro.' },
  'review.startError.countTooHigh': {
    ar: 'لم يعد هذا المحور يحتوي على العدد الذي اخترته من الأسئلة. أعد تحميل الصفحة واختر عدداً أقل.',
    fr: "Ce chapitre ne contient plus le nombre de questions choisi. Rechargez la page et choisissez un nombre plus faible.",
  },
  'review.startError.generic': { ar: 'تعذر بدء المراجعة. الرجاء المحاولة مرة أخرى لاحقاً.', fr: 'Impossible de démarrer la révision. Veuillez réessayer plus tard.' },
  'review.timeUpWhileAway': {
    ar: 'انتهت المهلة الزمنية المخصصة لهذه المراجعة أثناء غيابك عن الصفحة. لقد أجبتَ على {{answered}} من {{total}} سؤالاً. اضغط أدناه لتسجيل هذه الإجابات وعرض نتيجتك.',
    fr: "Le temps imparti pour cette révision a expiré pendant votre absence de la page. Vous avez répondu à {{answered}} question(s) sur {{total}}. Appuyez ci-dessous pour enregistrer ces réponses et voir votre résultat.",
  },

  // -- revision.html / revision.js (revision sheets — chrome only; sheet
  // body content itself is authored single-language and never translated) --
  'revision.pageTitle': { ar: 'ورقات المراجعة', fr: 'Fiches de révision' },
  'revision.offlineNotice': {
    ar: 'أنت غير متصل بالإنترنت الآن — تُعرض آخر نسخة تم تحميلها. قد لا تعمل الروابط الخارجية دون اتصال.',
    fr: "Vous n'êtes pas connecté à Internet — la dernière version téléchargée est affichée. Les liens externes peuvent ne pas fonctionner hors ligne.",
  },
  'revision.sheetUnavailable': { ar: 'لا توجد ورقة مراجعة لهذا المسار بعد. قريبًا!', fr: 'Aucune fiche de révision pour cette filière pour le moment. Bientôt disponible !' },
  'revision.glossary': { ar: '📖 المصطلحات الأساسية', fr: '📖 Glossaire essentiel' },
  'revision.distinctions': { ar: '⚖️ فروق مهمة يكثر الخلط فيها', fr: '⚖️ Distinctions importantes souvent confondues' },
  'revision.generalSources': { ar: 'مصادر عامة', fr: 'Sources générales' },
  'revision.officialSources': { ar: 'مصادر رسمية:', fr: 'Sources officielles :' },
  'revision.exampleLabel': { ar: 'مثال: {{example}}', fr: 'Exemple : {{example}}' },
  'revision.lastUpdated': { ar: 'آخر تحديث: {{date}}', fr: 'Dernière mise à jour : {{date}}' },
  'revision.loadFailed': { ar: 'تعذر تحميل ورقة المراجعة. الرجاء المحاولة مرة أخرى لاحقاً.', fr: 'Impossible de charger la fiche de révision. Veuillez réessayer plus tard.' },
  'revision.writtenPrompts': { ar: '✍️ مواضيع كتابية مع محاور الإجابة', fr: '✍️ Sujets écrits et plans de réponse' },
  'revision.interviewQuestions': { ar: '🎤 تحضير المقابلة', fr: "🎤 Préparation à l'entretien" },
  'revision.answerOutline': { ar: 'محاور الإجابة:', fr: 'Plan de réponse :' },
  'revision.strongAnswer': { ar: 'عناصر الإجابة القوية:', fr: "Critères d'une réponse solide :" },
  'revision.commonMistakes': { ar: 'أخطاء شائعة:', fr: 'Erreurs fréquentes :' },
  'revision.pdfDownload': { ar: 'تنزيل نسخة PDF شخصية', fr: 'Télécharger mon PDF personnalisé' },
  'revision.pdfGenerating': { ar: 'جارٍ إعداد ملفك…', fr: 'Préparation de votre fichier…' },
  'revision.pdfSubscriberOnly': { ar: 'يتطلب التنزيل اشتراكًا نشطًا على هذا الجهاز.', fr: 'Le téléchargement exige un abonnement actif sur cet appareil.' },
  'revision.pdfUnavailable': { ar: 'نسخة PDF غير متاحة لهذا المسار حاليًا.', fr: "La version PDF n’est pas disponible pour cette filière." },
  'revision.pdfRetryLater': { ar: 'الملف قيد الإعداد. حاول مرة أخرى بعد قليل.', fr: 'Le fichier est en préparation. Réessayez dans un instant.' },
  'revision.pdfOffline': { ar: 'يجب الاتصال بالإنترنت لتنزيل الملف.', fr: 'Une connexion Internet est nécessaire pour télécharger le fichier.' },
  'revision.pdfFailed': { ar: 'تعذر إعداد الملف. حاول مرة أخرى.', fr: 'Impossible de préparer le fichier. Veuillez réessayer.' },
};

/**
 * Looks up `key` for `lang`, falling back to Arabic then the raw key itself
 * (never throws — a missing key should degrade to *something* visible, not
 * break the page). `vars` fills `{{name}}`-style placeholders.
 */
export function t(key, lang, vars) {
  const entry = translations[key];
  let text = entry?.[lang] ?? entry?.ar ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{{${name}}}`, String(value));
    }
  }
  return text;
}

/**
 * Resolves a bilingual content map (`Track.name`, `question.question`,
 * `option.text`, `explanation` — all `{ar, fr}`) to the candidate's chosen
 * UI language, falling back to whichever language the content actually has.
 * Replaces the four copy-pasted local `bilingual()` helpers previously
 * duplicated in exam.js/trial.js/results.js/review.js, and status.js's own
 * hardcoded `.ar || .fr` preference.
 */
export function resolveBilingual(map, lang) {
  return map?.[lang] || map?.ar || map?.fr || '';
}

export function resolveDir(lang) {
  return lang === 'ar' ? 'rtl' : 'ltr';
}
