/** Сцены «говорю, хочу лучше»: квартира, работа, ужонд. Реплики в темпе жизни, числа надо не только услышать, но и сложить. */
import { build, dial, fork, l3, p, way, who, type LessonScene } from '../types';

export const SCENES_B1: LessonScene[] = [
  {
    id: 'wynajem', level: 'B1', emoji: '🔑', image: 'channel/posts/wynajem.jpg',
    title: l3(['Снять квартиру', 'Орендувати квартиру', 'Renting a flat']),
    partner: who('🧔', 'Хозяин квартиры', 'Власник квартири', 'Landlord'),
    intro: l3(['Бобек нашёл объявление и звонит хозяину. Договорись и не подпиши лишнего.', 'Бобек знайшов оголошення й дзвонить власникові. Домовся й не підпиши зайвого.', 'Bobek has found an ad and is calling the landlord. Make a deal and sign nothing you do not want.']),
    facts: l3(['свободна суббота · квартира нужна на полгода', 'вільна субота · квартира потрібна на пів року', 'free on Saturday · you need the flat for half a year']),
    phrases: [
      p('Czynsz nie obejmuje mediów.', 'Коммунальные в аренду не входят.', 'Комунальні в оренду не входять.', 'Utilities are not included in the rent.'),
      p('Kaucja jest zwrotna.', 'Залог возвращают.', 'Заставу повертають.', 'The deposit is refundable.'),
      p('Okres wypowiedzenia wynosi miesiąc.', 'О расторжении предупреждают за месяц.', 'Про розірвання попереджають за місяць.', 'The notice period is one month.'),
      p('Naprawa pieca leży po stronie właściciela.', 'За ремонт котла отвечает владелец.', 'За ремонт котла відповідає власник.', 'Boiler repairs are the landlord’s responsibility.'),
    ],
    moves: [
      build('wynajem-1', p('Dzień dobry! To mieszkanie na Ligocie. Chce pan obejrzeć?', 'Здравствуйте! Это квартира на Лиготе. Хотите посмотреть?', 'Добрий день! Це квартира на Ліготі. Хочете подивитися?', 'Hello! It’s the flat in Ligota. Would you like to see it?'),
        p('Czy mogę obejrzeć mieszkanie w sobotę?', 'Можно посмотреть квартиру в субботу?', 'Можна подивитися квартиру в суботу?', 'Can I see the flat on Saturday?'), {
          image: 'quiz/mieszkanie.jpg',
          task: ['Попроси показать квартиру в субботу.', 'Попроси показати квартиру в суботу.', 'Ask to see the flat on Saturday.'],
          tiles: ['czy', 'mogę', 'obejrzeć', 'mieszkanie', 'w', 'sobotę'], extra: ['obejrzę', 'sobota', 'może', 'mieszkania'],
          also: ['czy w sobotę mogę obejrzeć mieszkanie', 'czy mogę w sobotę obejrzeć mieszkanie', 'czy mogę mieszkanie obejrzeć w sobotę', 'czy mieszkanie mogę obejrzeć w sobotę', 'czy mogę obejrzeć w sobotę mieszkanie'],
          explain: ['После mogę — неопределённая форма: obejrzeć. Obejrzę — «посмотрю». День с w: sobota → w sobotę.', 'Після mogę — неозначена форма: obejrzeć. Obejrzę — «подивлюся». День із w: sobota → w sobotę.', 'After mogę use the infinitive: obejrzeć. Obejrzę is “I will see”. Days take w: sobota → w sobotę.'],
        }),
      dial('wynajem-2', p('Czynsz to dwa tysiące osiemset złotych plus media, mniej więcej trzysta złotych.', 'Аренда — две тысячи восемьсот злотых плюс коммунальные, примерно триста злотых.', 'Оренда — дві тисячі вісімсот злотих плюс комунальні, приблизно триста злотих.', 'The rent is two thousand eight hundred zlotys plus utilities, about three hundred.'), '3100', '____ zł', {
        task: ['Сколько выйдет в месяц за всё вместе? Посчитай и набери.', 'Скільки вийде на місяць за все разом? Порахуй і набери.', 'How much is it per month altogether? Add it up and dial it in.'],
        explain: ['2800 + 300 = 3100. Media — не «медиа», а вода, свет и газ. Mniej więcej — «примерно».', '2800 + 300 = 3100. Media — не «медіа», а вода, світло й газ. Mniej więcej — «приблизно».', '2800 + 300 = 3100. Media here means water, power and gas. Mniej więcej is “more or less”.'],
      }),
      fork('wynajem-3', p('Oczywiście. Umowę podpiszemy na rok. Pasuje panu?', 'Конечно. Договор подпишем на год. Вас устраивает?', 'Звісно. Договір підпишемо на рік. Вам підходить?', 'Of course. We’ll sign the contract for a year. Does that suit you?'), [
        way('Wolałbym na pół roku.', ['Мне бы лучше на полгода.', 'Мені б краще на пів року.', 'I’d rather have six months.'], ['Хозяин думает и соглашается: на полгода так на полгода.', 'Власник думає й погоджується: на пів року то на пів року.', 'The landlord thinks it over and agrees: six months it is.']),
        way('Wolałbym za pół roku.', ['Мне бы лучше через полгода.', 'Мені б краще через пів року.', 'I’d rather do it in six months.'], ['Хозяин пожимает плечами: через полгода квартиру займут другие.', 'Власник знизує плечима: через пів року квартиру займуть інші.', 'The landlord shrugs: in six months somebody else will be living here.']),
        way('Jasne, rok mi pasuje.', ['Конечно, год мне подходит.', 'Звісно, рік мені підходить.', 'Sure, a year suits me.'], ['Договор на год. А тебе нужно всего полгода — придётся расторгать.', 'Договір на рік. А тобі треба лише пів року — доведеться розривати.', 'The contract is for a year. You only need six months, so you will have to break it.']),
        way('Jasne, zapłacę z góry.', ['Конечно, заплачу вперёд.', 'Звісно, заплачу наперед.', 'Sure, I’ll pay up front.'], ['Хозяин рад деньгам вперёд. А срок так и остался — год.', 'Власник радий грошам наперед. А термін так і лишився — рік.', 'The landlord is happy to be paid up front. The term is still a year.']),
      ], {
        task: ['Хозяин называет срок договора. Послушай и ответь так, как нужно тебе.', 'Власник називає термін договору. Послухай і дай відповідь, як треба тобі.', 'The landlord names the length of the contract. Listen and say what you need.'],
        explain: ['На срок — na: na rok, na pół roku. Za pół roku — «через полгода». Z góry — «вперёд, заранее».', 'На термін — na: na rok, na pół roku. Za pół roku — «через пів року». Z góry — «наперед».', 'For a period use na: na rok, na pół roku. Za pół roku is “in six months”. Z góry is “in advance”.'],
      }),
      build('wynajem-4', p('Dzień dobry, panie Bobku! Zosia mówiła, że jest pan bardzo miły. Proszę, to jest umowa.', 'Здравствуйте, пан Бобек! Зося говорила, что вы очень милый. Прошу, вот договор.', 'Добрий день, пане Бобеку! Зося казала, що ви дуже милий. Прошу, ось договір.', 'Hello, Mr Bobek! Zosia said you are very nice. Here you are, this is the contract.'),
        p('Czy mogę najpierw przeczytać umowę?', 'Можно сначала прочитать договор?', 'Можна спершу прочитати договір?', 'Can I read the contract first?'), {
          image: 'quiz/biuro.jpg',
          task: ['Не спеши подписывать. Попроси сначала прочитать договор.', 'Не поспішай підписувати. Попроси спершу прочитати договір.', 'Do not rush to sign. Ask to read the contract first.'],
          tiles: ['czy', 'mogę', 'najpierw', 'przeczytać', 'umowę'], extra: ['podpisać', 'umowa', 'przeczytam'],
          also: ['czy najpierw mogę przeczytać umowę', 'czy mogę umowę najpierw przeczytać', 'czy mogę przeczytać najpierw umowę', 'czy umowę mogę najpierw przeczytać', 'czy mogę przeczytać umowę'],
          explain: ['Najpierw — «сначала». Przeczytać — прочитать до конца, podpisać — подписать. Umowa → umowę.', 'Najpierw — «спершу». Przeczytać — прочитати до кінця, podpisać — підписати. Umowa → umowę.', 'Najpierw is “first”. Przeczytać is to read through, podpisać is to sign. Umowa → umowę.'],
        }),
      build('wynajem-5', p('Słucham pana, o co chodzi?', 'Слушаю вас, в чём дело?', 'Слухаю вас, у чому річ?', 'Yes, what is it about?'),
        p('Ogrzewanie nie działa. Kiedy ktoś to naprawi?', 'Отопление не работает. Когда это кто-нибудь починит?', 'Опалення не працює. Коли це хтось полагодить?', 'The heating isn’t working. When will someone fix it?'), {
          image: 'channel/posts/hydraulik.jpg',
          task: ['Прошла неделя, батареи холодные. Скажи, что отопление не работает, и спроси, когда починят.', 'Минув тиждень, батареї холодні. Скажи, що опалення не працює, і спитай, коли полагодять.', 'A week later the radiators are cold. Say the heating is not working and ask when someone will fix it.'],
          tiles: ['ogrzewanie', 'nie', 'działa', 'kiedy', 'ktoś', 'to', 'naprawi'], extra: ['działać', 'naprawić', 'nikt'],
          also: ['nie działa ogrzewanie kiedy ktoś to naprawi', 'ogrzewanie nie działa kiedy to ktoś naprawi', 'nie działa ogrzewanie kiedy to ktoś naprawi'],
          explain: ['Działa — «работает» о вещах, pracuje — о людях. Naprawi — «починит», naprawić — «починить».', 'Działa — «працює» про речі, pracuje — про людей. Naprawi — «полагодить», naprawić — неозначена форма.', 'Działa is “works” for things, pracuje for people. Naprawi is “will fix”, naprawić is “to fix”.'],
        }),
    ],
    posts: ['ch-p-niche-wynajem', 'ch-p-niche-awaria'],
  },
  {
    id: 'praca', level: 'B1', emoji: '💼', image: 'quiz/biuro.jpg',
    title: l3(['Собеседование', 'Співбесіда', 'A job interview']),
    partner: who('🧑‍💼', 'Начальник склада', 'Начальник складу', 'Warehouse manager'),
    intro: l3(['Бобек пришёл устраиваться на склад. Расскажи о себе и выясни условия.', 'Бобек прийшов влаштовуватися на склад. Розкажи про себе й з’ясуй умови.', 'Bobek is applying for a job at a warehouse. Talk about yourself and find out the terms.']),
    facts: l3(['два года работы на складе · на старом месте отработать ещё две недели', 'два роки роботи на складі · на старому місці відпрацювати ще два тижні', 'two years of warehouse work · two more weeks to work at the old job']),
    phrases: [
      p('W tym tygodniu pracuję na drugiej zmianie.', 'На этой неделе я работаю во вторую смену.', 'Цього тижня я працюю в другу зміну.', 'I’m on the second shift this week.'),
      p('Zarabiam cztery tysiące złotych netto.', 'Я зарабатываю четыре тысячи злотых чистыми.', 'Я заробляю чотири тисячі злотих чистими.', 'I earn four thousand zlotys net.'),
      p('Za nadgodziny przysługuje dodatkowe wynagrodzenie', 'За переработку полагается доплата', 'За понаднормові належить доплата', 'Overtime is paid extra'),
      p('Najpierw mam okres próbny, potem umowę na czas nieokreślony.', 'Сначала испытательный срок, потом бессрочный договор.', 'Спершу випробувальний термін, потім безстроковий договір.', 'First a trial period, then a permanent contract.'),
    ],
    moves: [
      build('praca-1', p('Czy ma pan doświadczenie?', 'У вас есть опыт?', 'У вас є досвід?', 'Do you have any experience?'),
        p('Mam dwa lata doświadczenia w magazynie.', 'У меня два года опыта на складе.', 'У мене два роки досвіду на складі.', 'I have two years of warehouse experience.'), {
          image: 'channel/posts/przeprowadzka.jpg',
          task: ['Скажи, что у тебя два года опыта на складе.', 'Скажи, що в тебе два роки досвіду на складі.', 'Say you have two years of warehouse experience.'],
          tiles: ['mam', 'dwa', 'lata', 'doświadczenia', 'w', 'magazynie'], extra: ['lat', 'dwie', 'doświadczenie', 'sklepie'],
          also: ['mam w magazynie dwa lata doświadczenia', 'dwa lata doświadczenia w magazynie'],
          explain: ['Magazyn — это склад, а не магазин (sklep). Два, три, четыре года — lata, пять и больше — lat.', 'Magazyn — це склад, а не магазин (sklep). Два, три, чотири роки — lata, п’ять і більше — lat.', 'Magazyn is a warehouse, not a shop (sklep). Two, three, four years are lata; five or more are lat.'],
        }),
      fork('praca-2', p('Od kiedy może pan zacząć?', 'С какого времени можете начать?', 'Відколи можете почати?', 'When can you start?'), [
        way('Za dwa tygodnie.', ['Через две недели.', 'Через два тижні.', 'In two weeks.'], ['Начальник отмечает дату в календаре: договорились.', 'Начальник позначає дату в календарі: домовилися.', 'The manager marks the date in the calendar: deal.']),
        way('Od dwóch tygodni.', ['Уже две недели.', 'Уже два тижні.', 'For two weeks already.'], ['Начальник листает журнал: разве Бобек здесь уже работает?', 'Начальник гортає журнал: хіба Бобек тут уже працює?', 'The manager checks the list: has Bobek been working here already?']),
        way('Na dwa tygodnie.', ['На две недели.', 'На два тижні.', 'For two weeks only.'], ['Начальник хмурится: ему нужен человек надолго, а не на две недели.', 'Начальник хмуриться: йому потрібна людина надовго, а не на два тижні.', 'The manager frowns: he needs someone long-term, not for two weeks.']),
        way('Dwa tygodnie temu.', ['Две недели назад.', 'Два тижні тому.', 'Two weeks ago.'], ['Начальник смеётся: машины времени на складе пока нет.', 'Начальник сміється: машини часу на складі поки немає.', 'The manager laughs: the warehouse has no time machine yet.']),
      ], {
        say: 'Za dwa tygodnie.',
        task: ['Начальник спрашивает о сроках. Послушай и ответь.', 'Начальник питає про терміни. Послухай і дай відповідь.', 'The manager asks about timing. Listen and reply.'],
        explain: ['Za dwa tygodnie — через две недели, od dwóch tygodni — уже две недели, na dwa tygodnie — на две недели, temu — «назад».', 'Za dwa tygodnie — через два тижні, od dwóch tygodni — уже два тижні, na dwa tygodnie — на два тижні, temu — «тому».', 'Za dwa tygodnie is “in two weeks”, od dwóch tygodni “for two weeks now”, na dwa tygodnie “for two weeks”, temu is “ago”.'],
      }),
      build('praca-3', p('Pracujemy od ósmej do szesnastej. Przerwa na lunch jest o dwunastej i trwa pół godziny.', 'Работаем с восьми до шестнадцати. Перерыв на обед в двенадцать, он длится полчаса.', 'Працюємо з восьмої до шістнадцятої. Перерва на обід о дванадцятій, вона триває пів години.', 'We work from eight to four. The lunch break is at twelve and lasts half an hour.'),
        p('Jaka jest stawka za nadgodziny?', 'Какая ставка за переработку?', 'Яка ставка за понаднормові?', 'What is the overtime rate?'), {
          image: 'channel/posts/warsztat.jpg',
          task: ['А если остаться дольше? Спроси, какая ставка за переработку.', 'А якщо лишитися довше? Спитай, яка ставка за понаднормові.', 'What if you stay longer? Ask about the overtime rate.'],
          tiles: ['jaka', 'jest', 'stawka', 'za', 'nadgodziny'], extra: ['jaki', 'nadgodzin', 'od'],
          also: ['jaka stawka jest za nadgodziny', 'jaka jest za nadgodziny stawka', 'jaka stawka za nadgodziny'],
          explain: ['Nadgodziny — часы сверх нормы. Деньги «за что» — za + та же форма, что у предмета: za nadgodziny. Stawka — женский род: jaka.', 'Nadgodziny — години понад норму. Гроші «за що» — za + та сама форма, що в предмета: za nadgodziny. Stawka — жіночий рід: jaka.', 'Nadgodziny are hours beyond the norm. Money “for” something is za: za nadgodziny. Stawka is feminine, so jaka.'],
        }),
      dial('praca-4', p('Pensja wynosi pięć tysięcy złotych brutto, czyli około trzech tysięcy siedmiuset na rękę.', 'Зарплата — пять тысяч злотых до вычетов, то есть около трёх тысяч семисот на руки.', 'Зарплата — п’ять тисяч злотих до відрахувань, тобто близько трьох тисяч семисот на руки.', 'The salary is five thousand zlotys gross, that is about three thousand seven hundred take-home.'), '3700', '____ zł', {
        task: ['Сколько придёт тебе на карту? Набери сумму.', 'Скільки прийде тобі на картку? Набери суму.', 'How much will land in your account? Dial it in.'],
        explain: ['Brutto — до налогов, na rękę или netto — на руки. Około меняет числа: trzy tysiące → około trzech tysięcy.', 'Brutto — до податків, na rękę або netto — на руки. Około змінює числа: trzy tysiące → około trzech tysięcy.', 'Brutto is before tax, na rękę or netto is take-home pay. Około changes the number: trzy tysiące → około trzech tysięcy.'],
      }),
      build('praca-5', p('Dzień dobry. Na początek podpisujemy umowę na okres próbny — trzy miesiące.', 'Здравствуйте. Для начала подписываем договор на испытательный срок — три месяца.', 'Добрий день. Для початку підписуємо договір на випробувальний термін — три місяці.', 'Hello. To begin with, we sign a trial contract for three months.'),
        p('Rozumiem. A potem umowa na czas nieokreślony?', 'Понимаю. А потом бессрочный договор?', 'Розумію. А потім безстроковий договір?', 'I see. And then a permanent contract?'), {
          image: 'channel/posts/praca-zdalna.jpg',
          task: ['Первый рабочий день. Скажи, что всё ясно, и уточни: а потом — бессрочный договор?', 'Перший робочий день. Скажи, що все ясно, і уточни: а потім — безстроковий договір?', 'Your first day. Say you understand and check: is it a permanent contract after that?'],
          tiles: ['rozumiem', 'a potem', 'umowa', 'na czas', 'nieokreślony'], extra: ['określony', 'umowę', 'w czasie'],
          also: ['a potem umowa na czas nieokreślony', 'rozumiem a potem umowę na czas nieokreślony'],
          explain: ['Określony — «определённый»: договор с датой конца. Nieokreślony — без срока. Две буквы nie меняют всё.', 'Określony — «визначений»: договір із датою кінця. Nieokreślony — без терміну. Маленьке nie змінює все.', 'Określony means “fixed”: a contract with an end date. Nieokreślony has no end date. The little nie changes everything.'],
        }),
    ],
    posts: ['ch-p-niche-umowa', 'ch-p-niche-praca-szukam', 'ch-p-niche-magazyn'],
  },
  {
    id: 'urzad', level: 'B1', emoji: '🏛️', image: 'channel/posts/urzad-miasta.jpg',
    title: l3(['В ужонде', 'В ужонді', 'At the public office']),
    partner: who('🧑‍💼', 'Сотрудник ужонда', 'Працівник ужонду', 'Clerk'),
    intro: l3(['Карта побыту скоро кончится, и Бобек пришёл её продлить. Говорят здесь быстро и официально.', 'Карта побиту скоро закінчиться, і Бобек прийшов її продовжити. Говорять тут швидко й офіційно.', 'Your residence card is about to expire and Bobek is here to renew it. People speak fast and formally.']),
    facts: l3(['карта побыту до 15 июня · заявление и копия паспорта с собой · фото ещё нет', 'карта побиту до 15 червня · заява й копія паспорта із собою · фото ще немає', 'residence card valid until 15 June · application and passport copy with you · no photo yet']),
    phrases: [
      p('Dzień dobry, jestem w sprawie zameldowania i chcę pobrać numerek.', 'Здравствуйте, я по поводу прописки и хочу взять номерок.', 'Добрий день, я щодо прописки й хочу взяти номерок.', 'Hello, I’m here to register my address and I’d like to take a ticket.'),
      p('Proszę pobrać numerek i poczekać na swoją kolej.', 'Возьмите номерок и подождите своей очереди.', 'Візьміть номерок і зачекайте на свою чергу.', 'Please take a ticket and wait your turn.'),
      p('Do wniosku trzeba dołączyć wymagane dokumenty.', 'К заявлению нужно приложить требуемые документы.', 'До заяви треба додати потрібні документи.', 'You need to attach the required documents to the application.'),
      p('Wniosek trzeba złożyć w ciągu trzydziestu dni.', 'Заявление нужно подать в течение тридцати дней.', 'Заяву треба подати протягом тридцяти днів.', 'The application must be submitted within thirty days.'),
    ],
    moves: [
      build('urzad-1', p('W czym mogę pomóc?', 'Чем могу помочь?', 'Чим можу допомогти?', 'How can I help?'),
        p('Dzień dobry, jestem w sprawie karty pobytu.', 'Здравствуйте, я по поводу карты побыту.', 'Добрий день, я щодо карти побиту.', 'Hello, I’m here about a residence card.'), {
          image: 'quiz/urzad.jpg',
          task: ['Поздоровайся и скажи, что ты по поводу карты побыту.', 'Привітайся й скажи, що ти щодо карти побиту.', 'Say hello and explain you are here about a residence card.'],
          tiles: ['dzień dobry', 'jestem', 'w sprawie', 'karty', 'pobytu'], extra: ['kartę', 'na sprawę', 'pobyt'],
          also: ['jestem w sprawie karty pobytu', 'dzień dobry w sprawie karty pobytu'],
          explain: ['W sprawie + «чего»: w sprawie karty, w sprawie pracy. Фраза открывает любой официальный разговор. Na sprawę — это «на суд».', 'W sprawie + «чого»: w sprawie karty, w sprawie pracy. Фраза відкриває будь-яку офіційну розмову. Na sprawę — це «на суд».', 'W sprawie means “about, regarding”: w sprawie karty, w sprawie pracy. It opens any official talk. Na sprawę is “to a court hearing”.'],
        }),
      build('urzad-2', p('Proszę pobrać numerek i poczekać na swoją kolej.', 'Возьмите номерок и подождите своей очереди.', 'Візьміть номерок і зачекайте на свою чергу.', 'Please take a ticket and wait your turn.'),
        p('Dziękuję. A do którego okienka mam potem podejść?', 'Спасибо. А к какому окошку мне потом подойти?', 'Дякую. А до якого віконця мені потім підійти?', 'Thank you. And which window should I go to then?'), {
          task: ['Поблагодари и спроси, к какому окошку потом подойти.', 'Подякуй і спитай, до якого віконця потім підійти.', 'Say thank you and ask which window to go to after that.'],
          tiles: ['dziękuję', 'a do', 'którego', 'okienka', 'mam', 'potem', 'podejść'], extra: ['okienko', 'który', 'odejść'],
          also: ['dziękuję a do którego okienka potem mam podejść', 'dziękuję a do którego okienka mam podejść potem', 'dziękuję a do którego okienka mam podejść', 'a do którego okienka mam potem podejść'],
          explain: ['Do меняет оба слова: które okienko → do którego okienka. Podejść — подойти, odejść — отойти.', 'Do змінює обидва слова: które okienko → do którego okienka. Podejść — підійти, odejść — відійти.', 'Do changes both words: które okienko → do którego okienka. Podejść is to come up to, odejść is to walk away.'],
        }),
      build('urzad-3', p('Do kiedy jest ważna pańska karta pobytu?', 'До какого числа действительна ваша карта побыту?', 'До якого числа дійсна ваша карта побиту?', 'How long is your residence card valid?'),
        p('Moja karta jest ważna do piętnastego czerwca. Muszę ją przedłużyć', 'Моя карта действует до пятнадцатого июня. Мне надо её продлить', 'Моя карта дійсна до п’ятнадцятого червня. Мені треба її продовжити', 'My card is valid until the fifteenth of June. I need to renew it'), {
          image: 'channel/posts/urzad-miasta-2.jpg',
          task: ['Скажи, что карта действует до 15 июня и её надо продлить.', 'Скажи, що карта дійсна до 15 червня і її треба продовжити.', 'Say the card is valid until 15 June and you need to renew it.'],
          tiles: ['moja karta', 'jest ważna', 'do', 'piętnastego', 'czerwca', 'muszę', 'ją', 'przedłużyć'], extra: ['pięćdziesiątego', 'czerwiec', 'jej'],
          also: ['muszę ją przedłużyć moja karta jest ważna do piętnastego czerwca', 'jest ważna do piętnastego czerwca muszę ją przedłużyć', 'do piętnastego czerwca muszę ją przedłużyć'],
          explain: ['Дата после do: piętnastego czerwca. Czerwiec — июнь, lipiec — июль. Продлеваем «что»: ją, а jej — «ей» или «её» с отрицанием.', 'Дата після do: piętnastego czerwca. Czerwiec — червень, lipiec — липень. Продовжуємо «що»: ją, а jej — «їй» або «її» із запереченням.', 'A date after do: piętnastego czerwca. Czerwiec is June, lipiec is July. Renew “it”: ją. Jej is “to her” or goes with a negation.'],
        }),
      fork('urzad-4', p('Czy ma pan wszystkie wymagane dokumenty?', 'У вас есть все требуемые документы?', 'У вас є всі потрібні документи?', 'Do you have all the required documents?'), [
        way('Brakuje mi tylko zdjęcia.', ['Не хватает только фотографии.', 'Бракує лише фотографії.', 'I’m only missing a photo.'], ['Сотрудник кивает: фотобудка в холле, успеешь до своей очереди.', 'Працівник киває: фотобудка в холі, встигнеш до своєї черги.', 'The clerk nods: there is a photo booth in the hall, you have time.']),
        way('Brakuje mi tylko wniosku.', ['Не хватает только заявления.', 'Бракує лише заяви.', 'I’m only missing the application.'], ['Тебе дают пустой бланк, хотя заполненный уже лежит в папке.', 'Тобі дають порожній бланк, хоча заповнений уже лежить у теці.', 'You get a blank form, although a completed one is in your folder.']),
        way('Tak, wszystko już wysłane.', ['Да, всё уже отправлено.', 'Так, усе вже надіслано.', 'Yes, everything has been sent.'], ['Сотрудник ищет в системе и ничего не находит: документы-то у тебя.', 'Працівник шукає в системі й нічого не знаходить: документи ж у тебе.', 'The clerk searches the system and finds nothing: the papers are with you.']),
        way('Tak, mam cały komplet.', ['Да, у меня полный комплект.', 'Так, у мене повний комплект.', 'Yes, I have the full set.'], ['Сотрудник раскрывает папку: а где фотография? Придётся зайти ещё раз.', 'Працівник розгортає теку: а де фотографія? Доведеться зайти ще раз.', 'The clerk opens the folder: where is the photo? You will have to come back.']),
      ], {
        task: ['Сотрудник проверяет, всё ли готово. Послушай и ответь честно.', 'Працівник перевіряє, чи все готово. Послухай і дай чесну відповідь.', 'The clerk checks if everything is ready. Listen and answer honestly.'],
        explain: ['Brakuje mi + «чего»: brakuje mi zdjęcia. Wniosek — заявление, zdjęcie — фото, komplet — полный набор.', 'Brakuje mi + «чого»: brakuje mi zdjęcia. Wniosek — заява, zdjęcie — фото, komplet — повний набір.', 'Brakuje mi means “I’m missing”: brakuje mi zdjęcia. Wniosek is an application, zdjęcie a photo, komplet a full set.'],
      }),
      dial('urzad-5', p('Wniosek trzeba złożyć do trzydziestego pierwszego marca.', 'Заявление нужно подать до тридцать первого марта.', 'Заяву треба подати до тридцять першого березня.', 'The application must be submitted by the thirty-first of March.'), '3103', '__.__', {
        task: ['Крайний срок! Набери дату: день и месяц цифрами.', 'Крайній термін! Набери дату: день і місяць цифрами.', 'The deadline! Dial the date: day, then month, in digits.'],
        explain: ['Trzydziesty pierwszy — 31-е, после do оба слова меняются: trzydziestego pierwszego. Marzec — март, maj — май.', 'Trzydziesty pierwszy — 31-ше, після do обидва слова змінюються: trzydziestego pierwszego. Marzec — березень, maj — травень.', 'Trzydziesty pierwszy is the 31st, and after do both words change: trzydziestego pierwszego. Marzec is March, maj is May.'],
      }),
    ],
    posts: ['ch-p-niche-urzad', 'ch-p-native-okienko', 'ch-p-rule-daty'],
  },
];
