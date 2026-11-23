const sourcesAr = [
  { label: 'الجريدة الرسمية: القانون رقم 2020-007 المتعلق بحماية المستهلك', url: 'https://www.msgg.gov.mr/sites/default/files/2021-04/J.O.%201465A%20DU%2015.07.2020.pdf' },
  { label: 'الجريدة الرسمية: النظام الأساسي الخاص بقطاع التجارة والصناعة', url: 'https://www.msgg.gov.mr/sites/default/files/2025-07/J.O.1585ADU15.07.2025.pdf' },
  { label: 'وزارة التجارة والسياحة: قانون الأسعار والمنافسة', url: 'https://www.commerce.gov.mr/?q=node/1568' },
  { label: 'وزارة التجارة والسياحة: مهام مديرية حماية المستهلك وقمع الغش', url: 'https://commerce.gov.mr/?q=node/1242' },
  { label: 'وزارة التجارة والسياحة: النصوص القانونية والتنظيمية', url: 'https://www.commerce.gov.mr/?q=node/1276' },
];

const sourcesFr = [
  { label: 'Journal officiel : loi n° 2020-007 relative à la protection du consommateur', url: 'https://www.msgg.gov.mr/sites/default/files/2021-04/J.O.%201465A%20DU%2015.07.2020.pdf' },
  { label: 'Journal officiel : statut particulier du secteur du commerce et de l’industrie', url: 'https://www.msgg.gov.mr/sites/default/files/2025-07/J.O.1585ADU15.07.2025.pdf' },
  { label: 'Ministère du Commerce et du Tourisme : droit des prix et de la concurrence', url: 'https://www.commerce.gov.mr/?q=node/1568' },
  { label: 'Ministère du Commerce et du Tourisme : missions de la protection des consommateurs et de la répression des fraudes', url: 'https://commerce.gov.mr/?q=node/1242' },
  { label: 'Ministère du Commerce et du Tourisme : textes législatifs et réglementaires', url: 'https://www.commerce.gov.mr/?q=node/1276' },
];

const arSections = [
  ['legal', 'الإطار القانوني والمؤسسي للرقابة الاقتصادية', [
    'ينطلق عمل مفتش الأسعار من مبدأ الشرعية: لا معاينة ولا طلب وثيقة ولا حجز ولا اقتراح جزاء إلا داخل الاختصاص وبالسند الذي يجيزه النص. لذلك يحدد المفتش أولًا صفته، والجهة المختصة، وطبيعة العملية، ثم يميز بين جمع المعلومات، وإثبات المخالفة، واتخاذ القرار الذي قد يعود إلى سلطة أخرى.',
    'تتوزع الرقابة الاقتصادية بين قواعد الأسعار والمنافسة، وحماية المستهلك، وقمع الغش، والمترولوجيا، والنصوص المنظمة للسلع أو الظروف الاستثنائية. لا يكفي العثور على سعر مرتفع للحكم بالمخالفة؛ بل يلزم تحديد القاعدة الواجبة التطبيق، وهل السعر حر أم منظم، وما الواقعة التي تحقق عناصر المخالفة.',
    'التدرج القانوني مهم في التحليل: القانون يقرر المبادئ والحقوق والمخالفات، والتنظيم يبين إجراءات التنفيذ، والقرار الإداري يطبق القاعدة داخل حدوده. عند التعارض الظاهري يجب التحقق من تاريخ النص ونطاقه والجهة التي أصدرته، وعدم إنشاء التزام من منشور أو ممارسة لا سند لها.',
    'يفصل المفتش بين دوره الفني ودور سلطة القرار. فهو يوثق الوقائع والقياسات والأقوال والمستندات بموضوعية، ويقترح التكييف أو الإجراء ضمن اختصاصه، لكنه لا يغير النتيجة لإرضاء طرف ولا يفترض العقوبة قبل اكتمال الدليل وضمان حق المعني في إبداء ملاحظاته.',
    'في سؤال الحالة يبدأ الجواب الصحيح عادة بفحص الاختصاص والسند والوقائع القابلة للإثبات. والجواب الضعيف يقفز مباشرة إلى الإغلاق أو المصادرة أو العقوبة، أو يخلط بين الاشتباه والدليل، أو يجعل حماية المستهلك مبررًا لتجاوز الإجراءات التي تحمي سلامة الملف نفسه.',
  ]],
  ['competition', 'حرية الأسعار والمنافسة والتحقيق الاقتصادي', [
    'الأصل أن السعر يتكون في السوق من تفاعل العرض والطلب والتكاليف والمنافسة، مع إمكان تدخل تنظيمي محدد بنص أو بظرف استثنائي. ارتفاع السعر وحده لا يثبت اتفاقًا أو احتكارًا؛ فالتحقيق يقارن تطور التكلفة والمخزون والواردات والطلب وسلوك عدة متعاملين قبل استنتاج السبب.',
    'تحديد السوق المعنية يسبق تقييم القوة السوقية: ينظر إلى قابلية المنتجات للاستبدال من منظور المستهلك، وإلى المجال الجغرافي الذي تتقارب فيه شروط المنافسة. الحصة المرتفعة قرينة مفيدة لكنها ليست وحدها إثباتًا للوضع المهيمن، كما أن الهيمنة ليست مخالفة بذاتها وإنما قد تكون إساءة استعمالها.',
    'الاتفاق المقيد للمنافسة قد يظهر في تنسيق السعر أو تقسيم الزبائن أو الكميات أو شروط البيع. تشابه الأسعار لا يكفي وحده؛ فقد ينتج عن تكلفة مشتركة أو سعر مرجعي أو صدمة توريد. المطلوب البحث عن الاتصال أو النمط أو المستندات أو السلوك الذي لا يفسره القرار المستقل بصورة معقولة.',
    'في تحليل الإساءة تُفحص قدرة المتعامل، وطبيعة السلوك، وأثره الإقصائي أو الاستغلالي، والمبررات الموضوعية. البيع بسعر منخفض قد يكون منافسة نافعة، ولا يصبح افتراسيًا لمجرد أنه أقل من سعر منافس؛ يلزم فحص التكلفة والمدة والقدرة على الإقصاء والسياق الاقتصادي.',
    'التحقيق الجيد يبني فرضيات بديلة ويختبرها بدل البحث عن تأكيد رأي سابق. يجمع بيانات قابلة للمقارنة، يثبت مصدرها وفترتها ووحدتها، ويميز الارتباط عن السببية؛ فارتفاع أسعار عدة متاجر بالتزامن قد يبرره سعر الاستيراد أو النقل أو سعر الصرف ولا يثبت تلقائيًا تواطؤًا.',
  ]],
  ['consumer', 'حماية المستهلك وشفافية المعاملات', [
    'حق المستهلك في الإعلام يعني أن تكون خصائص السلعة وسعرها ووحدتها وشروط البيع والضمان واضحة قبل التعاقد. يقارن المفتش السعر المعروض بالسعر المحاسب به، ويتحقق من أن الإعلان لا يخفي شرطًا جوهريًا، وأن العبوة أو الرف أو المنصة الرقمية لا تقدم انطباعًا مضللًا.',
    'الفاتورة ليست مجرد ورقة؛ إنها أداة تتبع وإثبات تربط البائع والمشتري والسلعة والكمية والسعر والتاريخ. النقص المؤثر هو ما يمنع التحقق من المعاملة أو من الحقوق، ولذلك يصف المفتش العنصر الغائب وأثره بدل الاكتفاء بعبارة عامة مثل «الفاتورة غير صحيحة».',
    'تقييم الإعلان المضلل يعتمد على الانطباع الكلي لدى المستهلك المتوسط وعلى المعلومة الجوهرية المحذوفة، لا على صحة جملة منفردة فقط. عبارة «تخفيض 30%» تتطلب سعرًا مرجعيًا حقيقيًا وقابلًا للتحقق، كما يجب ألا تخفي الكمية المحدودة أو مدة العرض أو شروط الاستفادة.',
    'تُفحص شكاية المستهلك بترتيب مهني: تسجيل الهوية والمنتج والمكان والزمن، حفظ الفاتورة والصور والرسائل، تحديد الضرر والطلب، ثم فرزها حسب الاختصاص والاستعجال. الشكاية معلومة بداية وليست حكمًا نهائيًا، ويجب اختبارها بالمعاينة أو الوثائق أو القياس.',
    'في التجارة الإلكترونية تحفظ صفحة العرض وتاريخها والسعر والشروط ومسار الطلب والدفع والتسليم، لأن المحتوى قد يتغير. وتظل مبادئ الوضوح والمطابقة والضمان وعدم التضليل قائمة، مع عناية خاصة بهوية المورد وإثبات موافقة المستهلك والمعلومات المقدمة قبل الطلب.',
  ]],
  ['inspection', 'التفتيش والمحاضر وسلامة الدليل', [
    'تبدأ المهمة بخطة تحدد الهدف والنطاق والأساس القانوني والمخاطر والفريق والوثائق أو العينات المطلوبة. لكنها لا تحول التفتيش إلى قائمة جامدة؛ فإذا ظهرت واقعة جديدة يسجل المفتش سبب توسيع الفحص ويظل داخل حدود الاختصاص والتناسب.',
    'المعاينة تصف ما شوهد أو قيس مباشرة: المكان والوقت والمنتج والكمية والأداة والنتيجة. أما الاستنتاج فيأتي بعد ذلك. كتابة «وجدت عبوات بلا سعر على رف البيع» أدق من «التاجر يخدع المستهلك»، لأن الأولى واقعة قابلة للتحقق والثانية تكييف يحتاج عناصر إضافية.',
    'المحضر الجيد يثبت صفة المحرر واختصاصه، وهوية المعني، وتسلسل الوقائع، والوثائق والقياسات والعينات، وأقوال الطرف وملاحظاته، والتوقيعات أو سبب تعذرها. الاتساق بين المحضر والمرفقات أساسي؛ فاختلاف التاريخ أو رقم التشغيلة أو الكمية يضعف الملف.',
    'سلسلة الحيازة توثق من أخذ العينة أو الوثيقة، وكيف وُسمت وخُتمت وحُفظت ونُقلت، ومن تسلمها ومتى وبأي حالة. الغرض ليس كثرة النماذج، بل منع الشك في الاستبدال أو التلوث أو العبث وربط نتيجة المختبر بالعينة المأخوذة من الموقع المحدد.',
    'الحياد لا يعني السلبية: يستمع المفتش للاعتراض ويسجله ويطلب ما يدعمه، لكنه يطبق المعيار نفسه على الحالات المماثلة ولا يوقف الفحص لمجرد اعتراض المعني. كما لا يعدل الوقائع أو النتيجة لإرضاء الأغلبية؛ قابلية الملف للمراجعة أهم من سرعة إغلاقه.',
  ]],
  ['quality', 'الجودة وقمع الغش والمترولوجيا', [
    'المطابقة تعني مقارنة المنتج بما أعلن عنه وبما تفرضه المواصفة أو القاعدة النافذة: الاسم والتركيب والكمية والمنشأ والوسم والسلامة وشروط الحفظ. لا يثبت الغش بالانطباع؛ بل بعينة ممثلة، أو قياس صالح، أو وثيقة تربط الادعاء بحقيقة مختلفة.',
    'قبل الحكم على الوزن أو الحجم يتحقق المفتش من صلاحية أداة القياس وختمها ومعايرتها وصفرها ومجال استخدامها وطريقة التشغيل. خطأ الأداة أو استعمالها على سطح غير مستو قد يفسد النتيجة، لذلك توثق الأداة وظروف القياس والتكرار وهامش الخطأ المعتبر.',
    'سحب العينة يحدد المنتج والتشغيلة والعدد وطريقة الاختيار والعبوات والاختام والنقل والحفظ والنسخ أو العينات المقابلة عندما يفرضها الإجراء. العينة غير الممثلة قد تنتج تحليلًا صحيحًا مخبريًا لكنه غير صالح لإسناد النتيجة إلى كامل الدفعة.',
    'في تواريخ الصلاحية لا يكفي قراءة الرقم منفصلًا؛ يفحص نوع التاريخ وشروط الحفظ وسلامة العبوة والوسم وحالة المنتج. ويُعزل الخطر وفق السند والإجراء المناسبين، مع جرد واضح يمنع إعادة السلعة إلى التداول ويحفظ حق المراجعة.',
    'الحجز أو السحب أو الإتلاف إجراءات مختلفة في غرضها وآثارها ولا تُستبدل ببعضها تلقائيًا. يلزم سند واختصاص وجرد ووصف وحفظ وتوثيق للمصير النهائي، مع اختيار الإجراء المتناسب مع الخطر وقوة الدليل وإمكان تصحيح الوضع دون الإضرار غير اللازم.',
  ]],
  ['market', 'السوق والتموين وتكوين الأسعار والتحليل الكمي', [
    'يفكك المفتش السعر إلى عناصر قابلة للتحقق: سعر الشراء، والنقل، والتخزين، والرسوم، والفاقد، والهامش، مع أثر العرض والطلب والموسمية والمنافسة. لا تُساوى الزيادة في السعر بالزيادة في الربح؛ فقد ترتفع التكلفة أو تنخفض الكمية المبيعة.',
    'نسبة تغير السعر تساوي الفرق بين السعر الجديد والقديم مقسومًا على السعر القديم. أما هامش الربح على التكلفة فيقسم الربح على التكلفة، والهامش على سعر البيع يقسمه على سعر البيع؛ اختلاف المقام يجعل النسبتين غير قابلتين للاستبدال.',
    'مؤشر الأسعار يقيس تغير تكلفة سلة ذات أوزان وفترة أساس، وليس متوسطًا بسيطًا لكل الأسعار. يجب التحقق من ثبات الجودة والوحدة ونقطة البيع، ومعالجة السلعة المفقودة بطريقة معلنة، وعدم تعميم تغير منتج واحد على المستوى العام للأسعار.',
    'متابعة التموين تجمع الرصيد والتدفقات الداخلة والخارجة ومعدل الاستهلاك والمهلة اللازمة لإعادة التوريد. تغطية المخزون بالأيام تساوي المخزون المتاح مقسومًا على الاستهلاك اليومي المتوقع؛ لكنها تقدير يحتاج سيناريوهات إذا كان الطلب موسميًا أو التوريد متذبذبًا.',
    'الإحصاء الوصفي يساعد على كشف القيم الشاذة والانتشار والاتجاه، لكنه لا يعوض تصميم العينة. المتوسط يتأثر بالقيم المتطرفة، والوسيط أكثر مقاومة لها، والنسبة المئوية تختلف عن النقطة المئوية؛ الانتقال من 10% إلى 12% زيادة قدرها نقطتان مئويتان أو 20% نسبيًا.',
  ]],
  ['practice', 'الحساب المهني والأخلاقيات ومنهج حل الحالات', [
    'في الحساب المهني يكتب المترشح المعطيات والوحدة والمقام قبل العملية، ثم يختبر معقولية النتيجة. التخفيض المتتابع لا يجمع مباشرة: تخفيض 20% ثم 10% يطبق الثاني على السعر المتبقي، فيكون الأثر الكلي 28% لا 30%.',
    'عند مقارنة عرضين توحد الكمية والجودة والرسوم والشروط قبل مقارنة السعر. السعر الأقل للعبوة قد لا يكون الأقل للوحدة، والخصم قد لا يكون حقيقيًا إذا رُفع السعر المرجعي؛ لذلك يعتمد القرار على تكلفة قابلة للمقارنة ودليل محفوظ.',
    'منهج الحالة من خمس خطوات: تحديد السؤال المطلوب، استخراج الوقائع الثابتة، تسمية القاعدة أو المبدأ، تطبيقها على كل واقعة، ثم اختيار الإجراء المتناسب مع توثيق ما يلزم. الخيارات التي تقفز إلى النتيجة أو تضيف واقعة غير مذكورة تُستبعد.',
    'تعارض المصالح والهدية والضغط الشخصي مخاطر على نزاهة الرقابة. يتعين التصريح بالحالة والامتناع عند الاقتضاء وحفظ السر المهني وعدم استعمال المعلومات لتحقيق منفعة. الحياد يظهر في الأثر الكتابي: معيار واحد، أسئلة قابلة للتبرير، وملف يمكن لغير صاحبه مراجعته.',
    'إدارة الوقت في QCM تبدأ بتمييز نوع السؤال: تعريف مباشر، تمييز مفهومين، حساب خطوة واحدة، أو حالة متعددة العناصر. يقرأ المترشح كل خيار مستقلًا لأن السؤال متعدد الإجابات، ولا يفترض عدد الإجابات الصحيحة، ويرفض الخيار الصحيح نظريًا إذا لم يجب عن الواقعة المحددة.',
  ]],
];

const frSections = [
  ['legal', 'Cadre juridique et institutionnel du contrôle économique', [
    "L'action de l'inspecteur repose sur la légalité : toute demande de document, constatation, saisie ou proposition de sanction doit relever de sa compétence et d'un fondement applicable. Il identifie donc l'autorité compétente, la nature de l'opération et la différence entre collecte d'information, constat d'une infraction et décision administrative.",
    "Le contrôle économique mobilise plusieurs ensembles de règles : prix et concurrence, protection du consommateur, répression des fraudes, métrologie et textes propres à certains produits ou circonstances. Un prix élevé ne suffit pas à établir une infraction ; il faut préciser le régime du prix et démontrer les éléments matériels requis.",
    "La hiérarchie des normes structure le raisonnement : la loi fixe les principes et obligations, le règlement organise leur application et la décision individuelle les met en œuvre dans ses limites. En cas de doute, on vérifie la date, le champ d'application et l'auteur du texte sans créer une obligation à partir d'une simple pratique administrative.",
    "L'inspecteur distingue son appréciation technique du pouvoir de décision. Il décrit loyalement les faits, mesures, déclarations et pièces, propose une qualification dans son champ de compétence et respecte les observations de l'opérateur, sans promettre ni présumer la sanction avant l'achèvement du dossier.",
    "Dans une étude de cas, la réponse solide commence par la compétence, le fondement et les faits prouvables. La réponse fragile saute immédiatement à la fermeture ou à la confiscation, confond soupçon et preuve, ou invoque la protection du consommateur pour écarter les garanties procédurales qui sécurisent le dossier.",
  ]],
  ['competition', 'Liberté des prix, concurrence et enquête économique', [
    "En principe, le prix résulte de l'offre, de la demande, des coûts et de la concurrence, sous réserve d'un encadrement prévu par un texte ou justifié par une situation exceptionnelle. Une hausse isolée ne prouve ni entente ni monopole : l'enquête compare coûts, stocks, importations, demande et comportements de plusieurs opérateurs.",
    "La définition du marché pertinent précède l'analyse du pouvoir de marché. Elle examine la substituabilité des produits pour le consommateur et la zone où les conditions de concurrence sont suffisamment homogènes. Une forte part de marché est un indice, non une preuve automatique ; la position dominante n'est pas interdite en elle-même.",
    "Une entente restrictive peut porter sur les prix, les clients, les quantités, les territoires ou les conditions commerciales. Le parallélisme des prix ne suffit pas : il peut résulter d'un coût commun ou d'un choc d'approvisionnement. Il faut rechercher des contacts, documents ou comportements difficilement compatibles avec des décisions indépendantes.",
    "L'analyse d'un abus combine la puissance de l'entreprise, la nature de la pratique, ses effets d'éviction ou d'exploitation et ses justifications objectives. Un prix bas peut traduire une concurrence efficace ; il ne devient prédateur qu'après examen des coûts, de la durée, de la capacité d'éviction et du contexte.",
    "Une enquête robuste formule plusieurs hypothèses et tente de les réfuter. Les données doivent être comparables, sourcées, datées et exprimées dans la même unité. Une corrélation temporelle n'établit pas la causalité : importations, transport ou change peuvent expliquer une hausse simultanée sans concertation entre commerçants.",
  ]],
  ['consumer', 'Protection du consommateur et transparence commerciale', [
    "Le droit à l'information exige que les caractéristiques, le prix, l'unité, les conditions de vente et la garantie soient compréhensibles avant l'achat. L'inspecteur rapproche le prix affiché du prix facturé et vérifie qu'aucune condition essentielle n'est dissimulée sur le rayon, l'emballage ou l'interface numérique.",
    "La facture assure la traçabilité de la transaction : parties, produit, quantité, prix, date et mentions requises. Une anomalie doit être décrite précisément avec son effet sur le contrôle ou les droits du client ; la formule générale « facture irrégulière » ne permet pas de comprendre ni de corriger le manquement.",
    "Une publicité trompeuse s'apprécie par son impression d'ensemble et par les informations substantielles omises, non par la vérité d'une phrase isolée. L'annonce d'une remise suppose un prix de référence réel et vérifiable, ainsi qu'une information loyale sur la durée, le stock et les conditions de l'offre.",
    "La plainte du consommateur est enregistrée avec le produit, le lieu, la date, les pièces, le préjudice et la demande, puis orientée selon la compétence et l'urgence. Elle constitue un signal à vérifier, non une conclusion ; le constat, la mesure ou les documents doivent confirmer les faits pertinents.",
    "Dans le commerce électronique, il faut conserver la page de l'offre, sa date, le prix, les conditions et les traces de commande, paiement et livraison. Les exigences d'identification du fournisseur, de conformité, de garantie et de loyauté demeurent applicables malgré la modification possible du contenu en ligne.",
  ]],
  ['inspection', 'Inspection, procès-verbal et intégrité de la preuve', [
    "La mission commence par un plan précisant l'objectif, le périmètre, le fondement, les risques, l'équipe et les documents ou prélèvements utiles. Ce plan reste adaptable : un fait nouveau peut justifier une extension motivée du contrôle, à condition de respecter la compétence et la proportionnalité.",
    "Le constat décrit ce qui a été directement observé ou mesuré : lieu, heure, produit, quantité, instrument et résultat. L'interprétation vient ensuite. Écrire « douze articles sans prix sur le rayon de vente » est plus vérifiable que « le commerçant trompe ses clients », qui constitue déjà une qualification.",
    "Un procès-verbal fiable mentionne la qualité de son auteur, l'identité de l'intéressé, la chronologie, les pièces, mesures et prélèvements, les observations recueillies et les signatures ou leur impossibilité. Les dates, lots et quantités doivent correspondre exactement aux annexes pour préserver la cohérence du dossier.",
    "La chaîne de conservation indique qui a prélevé, identifié, scellé, stocké, transporté et reçu l'échantillon ou le document, à quel moment et dans quel état. Elle prévient les doutes sur une substitution, une contamination ou une altération et relie le résultat de laboratoire au prélèvement effectué sur place.",
    "L'impartialité n'est pas la passivité : l'inspecteur recueille l'objection, demande ses justificatifs et applique le même critère aux situations comparables. Il ne suspend pas automatiquement le contrôle à la première contestation et ne modifie jamais le résultat pour satisfaire une partie ou obtenir un accord rapide.",
  ]],
  ['quality', 'Qualité, répression des fraudes et métrologie', [
    "La conformité compare le produit à sa présentation et aux exigences applicables : identité, composition, quantité, origine, étiquetage, sécurité et conservation. La fraude ne se déduit pas d'une impression ; elle repose sur un prélèvement représentatif, une mesure valable ou une pièce établissant l'écart entre l'allégation et la réalité.",
    "Avant de conclure sur un poids ou un volume, l'inspecteur contrôle l'approbation de l'instrument, son scellement, son étalonnage, son zéro, sa plage et ses conditions d'utilisation. Une balance mal posée ou mal utilisée peut invalider le résultat ; l'instrument et la répétition de la mesure sont donc documentés.",
    "Le prélèvement identifie le produit, le lot, la quantité, la méthode de sélection, les récipients, les scellés, le transport et la conservation, ainsi que les échantillons contradictoires lorsque la procédure l'exige. Un laboratoire peut analyser correctement un prélèvement qui reste juridiquement non représentatif du lot.",
    "Pour une date de durabilité ou de péremption, on examine aussi la nature de la date, les conditions de stockage, l'intégrité de l'emballage, l'étiquetage et l'état réel du produit. Toute mise à l'écart doit être fondée, inventoriée et organisée pour empêcher une remise en circulation irrégulière.",
    "Saisie, retrait et destruction ont des finalités et des conséquences différentes. Chacune exige compétence, fondement, inventaire, conservation et traçabilité du sort final. La mesure choisie doit rester proportionnée au risque, à la solidité de la preuve et à la possibilité d'une mise en conformité efficace.",
  ]],
  ['market', 'Marchés, approvisionnement, formation des prix et analyse quantitative', [
    "L'analyse décompose le prix en éléments vérifiables : achat, transport, stockage, droits, pertes et marge, auxquels s'ajoutent offre, demande, saisonnalité et concurrence. Une hausse du prix de vente n'est pas nécessairement une hausse du bénéfice si les coûts progressent ou si les volumes diminuent.",
    "Le taux de variation rapporte l'écart au prix initial. La marge rapportée au coût divise le bénéfice par le coût, tandis que la marge rapportée au prix de vente le divise par le prix de vente. Ces pourcentages utilisent des dénominateurs différents et ne doivent jamais être substitués l'un à l'autre.",
    "Un indice des prix mesure l'évolution d'un panier pondéré par rapport à une période de base ; il ne correspond pas à la moyenne simple de tous les prix. Il faut contrôler qualité, unité et point de vente, traiter explicitement les produits absents et éviter de généraliser le mouvement d'un seul article.",
    "Le suivi de l'approvisionnement combine stock disponible, entrées, sorties, consommation et délai de réapprovisionnement. La couverture en jours divise le stock utilisable par la consommation quotidienne prévue, mais doit être présentée comme une estimation lorsque la demande est saisonnière ou l'arrivée des marchandises incertaine.",
    "La statistique descriptive repère tendance, dispersion et valeurs atypiques, sans réparer un mauvais échantillonnage. La moyenne est sensible aux extrêmes, la médiane y résiste davantage, et un point de pourcentage n'est pas un pourcentage : passer de 10 % à 12 % représente deux points, soit 20 % relativement.",
  ]],
  ['practice', 'Calcul professionnel, déontologie et méthode des cas', [
    "Dans un calcul professionnel, le candidat écrit les données, l'unité et le dénominateur avant l'opération, puis vérifie l'ordre de grandeur. Deux remises successives ne s'additionnent pas : une remise de 20 %, puis de 10 % sur le solde, produit une baisse globale de 28 % et non de 30 %.",
    "Pour comparer deux offres, il faut harmoniser quantité, qualité, taxes et conditions. Le paquet le moins cher n'est pas toujours le moins cher à l'unité, et une réduction peut être fictive si le prix de référence a été artificiellement relevé ; la conclusion doit reposer sur des données comparables et conservées.",
    "La méthode d'un cas comporte cinq étapes : identifier la question, extraire les faits établis, nommer la règle ou le principe, l'appliquer à chaque fait, puis choisir une mesure proportionnée avec sa documentation. Une option qui invente un fait ou saute directement à la sanction doit être écartée.",
    "Cadeau, intérêt personnel et pression extérieure menacent l'intégrité. L'agent déclare le conflit, se déporte si nécessaire, protège le secret professionnel et n'utilise pas l'information à son profit. L'impartialité se démontre par des critères constants et un dossier qu'un autre agent peut reprendre et auditer.",
    "Pour gérer un QCM, on distingue définition, comparaison de notions, calcul en une étape et cas à plusieurs faits. Chaque option se juge séparément puisque plusieurs réponses peuvent être exactes ; le nombre de bonnes réponses n'est jamais présumé et une proposition vraie en général peut être hors sujet dans le cas présenté.",
  ]],
];

const glossaryAr = [
  ['حرية الأسعار','تكوين الأسعار بالمنافسة ما لم يقرر نص نافذ تنظيمًا محددًا.'],['السوق المعنية','مجموعة المنتجات والمنطقة التي تتقارب فيها شروط المنافسة وقابلية الاستبدال.'],['الاتفاق المقيد','تنسيق بين متعاملين مستقلين يهدف أو يؤدي إلى تقييد المنافسة.'],['الوضع المهيمن','قوة سوقية تتيح استقلالًا ملحوظًا ولا تعد مخالفة بذاتها.'],['إساءة الاستغلال','استعمال غير مشروع للقوة السوقية بصورة إقصائية أو استغلالية.'],['التركيز الاقتصادي','عملية تغير السيطرة أو بنية السوق وتخضع للتقييم بحسب النص.'],['السعر المنظم','سعر أو هامش تحدده السلطة المختصة وفق سند ونطاق معلنين.'],['السعر المرجعي','قيمة قابلة للتحقق تستخدم لمقارنة السعر أو إثبات التخفيض.'],['الإعلام بالسعر','عرض السعر والوحدة والشروط بصورة واضحة قبل الشراء.'],['الفاتورة','وثيقة تربط أطراف المعاملة والسلعة والكمية والسعر والتاريخ.'],['المطابقة','اتفاق حقيقة المنتج مع الوصف والمواصفة والمتطلبات النافذة.'],['الإعلان المضلل','عرض يخلق انطباعًا غير صحيح أو يحذف معلومة جوهرية.'],['المعاينة','تسجيل ما شوهد أو قيس مباشرة بزمان ومكان محددين.'],['المحضر','وثيقة رسمية تجمع الوقائع والإجراءات والأدلة والأقوال.'],['سلسلة الحيازة','تتبع انتقال الدليل وحالته منذ جمعه حتى فحصه.'],['العينة الممثلة','عينة تعكس الدفعة وفق طريقة اختيار وحفظ موثقتين.'],['المترولوجيا','علم وتنظيم القياس وأدواته وصحة استعمالها.'],['المعايرة','مقارنة أداة القياس بمرجع معلوم لتحديد دقتها.'],['التشغيلة','كمية إنتاج محددة تشترك في ظروف أو رمز تتبع واحد.'],['السحب','إخراج منتج من التداول وفق إجراء موثق.'],['الحجز','وضع مال أو سلعة تحت السيطرة القانونية مؤقتًا وفق السند.'],['تكوين السعر','جمع عناصر التكلفة والهامش وتأثير ظروف السوق.'],['هامش الربح','الفرق بين الإيراد والتكلفة محسوبًا على أساس معلوم.'],['مؤشر الأسعار','مقياس تغير سلة مرجحة مقارنة بفترة أساس.'],['تغطية المخزون','عدد الأيام التي يغطيها المخزون وفق استهلاك متوقع.'],['المتوسط','مجموع القيم مقسومًا على عددها ويتأثر بالقيم المتطرفة.'],['الوسيط','القيمة الوسطى بعد ترتيب البيانات وهي أكثر مقاومة للتطرف.'],['النقطة المئوية','فرق مباشر بين نسبتين، لا نسبة التغير بينهما.'],['التناسب','اختيار الإجراء اللازم والأقل تجاوزًا لتحقيق الغرض المشروع.'],['تعارض المصالح','مصلحة خاصة قد تؤثر أو تبدو مؤثرة في حياد الموظف.'],
].map(([term,definition])=>({term,definition}));

const glossaryFr = [
  ['Liberté des prix','Formation concurrentielle des prix, sauf encadrement prévu par un texte applicable.'],['Marché pertinent','Produits et territoire où la substituabilité et les conditions de concurrence sont proches.'],['Entente restrictive','Coordination entre opérateurs indépendants ayant un objet ou un effet anticoncurrentiel.'],['Position dominante','Puissance de marché permettant une autonomie notable, sans être illicite par elle-même.'],['Abus de position dominante','Usage illicite de la puissance de marché à des fins d’éviction ou d’exploitation.'],['Concentration économique','Opération modifiant le contrôle ou la structure du marché selon les seuils applicables.'],['Prix réglementé','Prix ou marge fixé par l’autorité compétente sur un fondement défini.'],['Prix de référence','Valeur vérifiable servant à comparer un prix ou à justifier une réduction.'],['Information sur les prix','Présentation claire du prix, de l’unité et des conditions avant l’achat.'],['Facture','Document reliant parties, produit, quantité, prix et date de la transaction.'],['Conformité','Correspondance du produit avec sa présentation, la norme et les exigences applicables.'],['Publicité trompeuse','Présentation créant une impression fausse ou omettant une information substantielle.'],['Constat','Description datée et localisée de ce qui est directement observé ou mesuré.'],['Procès-verbal','Acte consignant faits, opérations, preuves et observations des parties.'],['Chaîne de conservation','Traçabilité de la preuve et de son état depuis la collecte jusqu’à l’analyse.'],['Échantillon représentatif','Prélèvement reflétant le lot selon une méthode documentée.'],['Métrologie','Science et réglementation de la mesure et des instruments de mesure.'],['Étalonnage','Comparaison d’un instrument avec une référence connue pour apprécier son exactitude.'],['Lot','Quantité de production partageant un même identifiant ou des conditions communes.'],['Retrait','Action de soustraire un produit de la commercialisation selon une procédure tracée.'],['Saisie','Placement temporaire d’un bien sous contrôle légal sur un fondement déterminé.'],['Formation du prix','Combinaison des coûts, de la marge et des conditions du marché.'],['Marge','Écart entre recette et coût, rapporté à une base explicitement choisie.'],['Indice des prix','Mesure de l’évolution d’un panier pondéré par rapport à une base.'],['Couverture de stock','Nombre de jours que le stock peut satisfaire selon une consommation prévue.'],['Moyenne','Somme des valeurs divisée par leur nombre, sensible aux valeurs extrêmes.'],['Médiane','Valeur centrale d’une série ordonnée, plus robuste aux extrêmes.'],['Point de pourcentage','Écart arithmétique entre deux taux, distinct de leur variation relative.'],['Proportionnalité','Choix de la mesure nécessaire et la moins excessive pour atteindre le but légal.'],['Conflit d’intérêts','Intérêt privé susceptible d’altérer ou de paraître altérer l’impartialité.'],
].map(([term,definition])=>({term,definition}));

const distinctionsAr = [
 ['ارتفاع السعر ≠ مخالفة','الارتفاع مؤشر للتحليل؛ المخالفة تحتاج قاعدة وعناصر ودليل.','قارن التكلفة والتوريد قبل الاستنتاج.'],['هيمنة ≠ إساءة','القوة السوقية ليست محظورة بذاتها؛ المحظور سلوك إساءة مثبت.','افحص الأثر والمبرر.'],['تشابه الأسعار ≠ اتفاق','التوازي قد ينتج عن تكلفة أو صدمة مشتركة.','ابحث عن قرائن التنسيق.'],['اشتباه ≠ إثبات','الاشتباه يوجه التحقيق ولا يحل محل المعاينة أو الوثيقة.','افصل الفرضية عن الواقعة.'],['معاينة ≠ تكييف','المعاينة تصف، والتكييف يربط الوصف بالقاعدة.','اكتب الواقعة أولًا.'],['حجز ≠ إتلاف','الحجز يحفظ الشيء؛ الإتلاف ينهيه ويحتاج سندًا وإثباتًا خاصين.','لا تقفز للإجراء الأشد.'],['معايرة ≠ ضبط الصفر','المعايرة تقارن بمرجع؛ الصفر فحص تشغيلي قبل القياس.','وثق الاثنين.'],['هامش على التكلفة ≠ هامش على البيع','اختلاف المقام ينتج نسبًا مختلفة.','سم المقام قبل الحساب.'],['نسبة مئوية ≠ نقطة مئوية','الانتقال من 10% إلى 12% نقطتان و20% نسبيًا.','حدد نوع المقارنة.'],['متوسط ≠ وسيط','المتوسط يتأثر بالقيم الشاذة أكثر من الوسيط.','اختر المقياس وفق البيانات.'],['شكوى ≠ حكم','الشكوى معلومة تحقق وليست إثباتًا نهائيًا.','اختبرها بدليل مستقل.'],['الحياد ≠ إيقاف الفحص','الاعتراض يسجل ويفحص ولا يلغي المهمة تلقائيًا.','طبّق معيارًا واحدًا.'],
].map(([pair,rule,example])=>({pair,rule,example}));

const distinctionsFr = [
 ['Hausse de prix ≠ infraction','La hausse est un signal ; l’infraction exige règle, éléments et preuve.','Comparer coûts et approvisionnement.'],['Domination ≠ abus','La puissance de marché n’est pas interdite ; son abus démontré peut l’être.','Examiner effet et justification.'],['Prix parallèles ≠ entente','Un coût commun peut produire des prix voisins sans concertation.','Rechercher des indices de coordination.'],['Soupçon ≠ preuve','Le soupçon oriente le contrôle mais ne remplace ni constat ni pièce.','Séparer hypothèse et fait.'],['Constat ≠ qualification','Le constat décrit ; la qualification rattache les faits à la règle.','Écrire les faits avant la conclusion.'],['Saisie ≠ destruction','La saisie conserve le bien ; la destruction l’élimine selon une procédure distincte.','Choisir une mesure proportionnée.'],['Étalonnage ≠ mise à zéro','L’étalonnage compare à une référence ; le zéro est un contrôle d’usage.','Documenter les deux.'],['Marge sur coût ≠ marge sur vente','Les dénominateurs différents produisent des taux différents.','Nommer la base du calcul.'],['Pourcentage ≠ point de pourcentage','De 10 % à 12 % : deux points, mais 20 % en variation relative.','Identifier la comparaison.'],['Moyenne ≠ médiane','La moyenne est plus sensible aux valeurs extrêmes.','Choisir selon la distribution.'],['Plainte ≠ décision','Une plainte déclenche une vérification et ne vaut pas jugement.','La corroborer par une preuve.'],['Impartialité ≠ arrêt du contrôle','La contestation est recueillie et examinée sans annuler automatiquement la mission.','Appliquer un critère constant.'],
].map(([pair,rule,example])=>({pair,rule,example}));

const categoryLabels = {
  ar: { legal: 'القانون والمؤسسات', competition: 'المنافسة', consumer: 'حماية المستهلك', inspection: 'التفتيش', quality: 'الجودة والقياس', market: 'تحليل السوق', practice: 'التطبيق المهني' },
  fr: { legal: 'Droit et institutions', competition: 'Concurrence', consumer: 'Protection du consommateur', inspection: 'Inspection', quality: 'Qualité et métrologie', market: 'Analyse des marchés', practice: 'Pratique professionnelle' },
};

function sections(raw, sources, language) {
  return raw.map(([domainId,title,bullets]) => ({ domainId, category: categoryLabels[language][domainId], title, bullets, sources }));
}

export const PRICE_INSPECTOR_REFERENCE_SPECS = Object.freeze({
  ar: {
    pdfEnabled: true, language: 'ar', title: 'كتيب المراجعة المعمق — مفتش أسعار',
    subtitle: 'مرجع تعليمي عملي في الرقابة الاقتصادية والمنافسة وحماية المستهلك والتفتيش وتحليل السوق.',
    updatedLabel: 'نسخة مراجعة — نوفمبر 2026',
    disclaimer: 'هذا كتيب تحضيري مبني على النصوص والمهام الرسمية المتاحة، ولا يغني عن الرجوع إلى النص النافذ. لا يتضمن أسئلة البنك أو مفاتيح الإجابة.',
    howToUse: ['اقرأ الفصل ثم لخص القاعدة والواقعة والإجراء في ثلاث جمل.', 'راجع المصطلحات والفروق قبل الانتقال إلى حالات التطبيق.', 'في الأرقام احفظ معنى المقام وطريقة تفسير النتيجة لا الرقم وحده.', 'ارجع دائمًا إلى المصدر الرسمي عند حفظ مادة أو أجل أو عقوبة.'],
    glossary: glossaryAr, distinctionCards: distinctionsAr, sections: sections(arSections, sourcesAr, 'ar'), sources: sourcesAr,
  },
  fr: {
    pdfEnabled: true, language: 'fr', title: 'Manuel de révision approfondie — Inspecteur des prix',
    subtitle: 'Référence pédagogique pratique sur le contrôle économique, la concurrence, la consommation, l’inspection et l’analyse des marchés.',
    updatedLabel: 'Version révisée — novembre 2026',
    disclaimer: 'Ce manuel de préparation repose sur les textes et missions officiels disponibles. Il ne remplace pas la lecture des textes en vigueur et ne contient ni questions de la banque ni corrigé.',
    howToUse: ['Après chaque chapitre, résumer la règle, le fait et la mesure en trois phrases.', 'Réviser le glossaire et les distinctions avant les cas d’application.', 'Pour chaque calcul, identifier le dénominateur et interpréter le résultat.', 'Consulter le texte officiel avant de mémoriser un article, un délai ou une sanction.'],
    glossary: glossaryFr, distinctionCards: distinctionsFr, sections: sections(frSections, sourcesFr, 'fr'), sources: sourcesFr,
  },
});

export function applyPriceInspectorReference(bank, language) {
  const revision = PRICE_INSPECTOR_REFERENCE_SPECS[language];
  if (!revision) throw new Error('unsupported-price-inspector-language');
  return { ...bank, questions: bank.questions, revision: structuredClone(revision) };
}
