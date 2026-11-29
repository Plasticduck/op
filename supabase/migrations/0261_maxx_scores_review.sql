-- NOT YET APPLIED to production: written and tested 2026-11-24, held by Kevan on 2026-11-29.
-- Apply only with his OK, the project's way (never supabase db push), then run
-- supabase/tests/maxx_scores.sql and delete these three lines.
-- Super Mighty Maxx's leaderboard (0260), after review. Three changes:
--
-- 1. The time a score is posted is the server's. 0260 took created_at from the caller, so one
--    request dated 'infinity' sat at the top of THIS WEEK for good (and a date the browser cannot
--    read broke the game page's Leaderboard panel), and rows dated in the past were never counted
--    by the limit of 6 posts in 2 minutes.
-- 2. That limit holds when posts arrive together. Under READ COMMITTED a count taken while another
--    post by the same login is still uncommitted misses it, so parallel posts all passed. The guard
--    now takes a lock per login first; the count after it is a statement of its own, so it sees a
--    post that committed while it waited. Posts are rare, so the lock costs nothing.
-- 3. maxx_name_ok() reads a name word by word. 0260 ran every letter together, which refused
--    dozens of real names (HARSHIT, YAMASHITA, JAMES LUTHER, JOSH ITO, ROWAN K.), while doubled
--    letters (SHIIT), joined words (DUMBASS), 1 for L, 6 or 9 for G, spaced digits (14 88) and many
--    slurs, Spanish words and respellings got through. The game's engine/names.ts keeps the same
--    rules, word for word; scripts/maxx/tests/names.mjs reads the lists out of this file.

create or replace function public.maxx_scores_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Whatever the caller sent: the week's board and the limit below both go by this time.
  new.created_at := now();
  -- One post at a time per login (until this transaction ends), so the count below sees the others.
  perform pg_advisory_xact_lock(hashtextextended('maxx_scores:' || coalesce(new.user_id::text, ''), 0));
  if (select count(*) from public.maxx_scores
      where user_id = new.user_id and created_at > now() - interval '2 minutes') >= 6 then
    raise exception 'maxx_scores: too many scores in a row' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- The guard's count, by login and time.
create index if not exists maxx_scores_user_recent_idx on public.maxx_scores (user_id, created_at desc);

-- Rows a caller dated before this migration: none are expected (the table was empty when this was
-- written), but one dated in the future or at infinity would stay on top of THIS WEEK.
delete from public.maxx_scores where not isfinite(created_at) or created_at > now() + interval '5 minutes';

-- How a name is read, once for each way of reading its digits (1 is I or L; 6 and 9 are G; 2 is Z):
-- - Words are its runs of letters; single letters in a row make one word (A.S.S, F U C K).
-- - Each word is also read squeezed: a letter three times or more counts twice (SHIIIT is SHIIT),
--   then a doubled vowel counts once (SHIIT is SHIT). Doubled consonants stay (BASS, PISS).
-- - hard: refused anywhere in the letters run together; nobody's name holds them, and NI GGER and
--   FU CKER must not get through.
-- - soft: parts of real names when two words run together (JAMES LUTHER holds SLUT, PEPE NISHI holds
--   PENIS): refused inside a word, or across words only from where a word starts (SH IT, PEN IS).
-- - edge: two everyday words joined (JACKASS), or words a real pair holds from its start (MARI
--   CONNOR, REED SKINNER): refused inside a word, or across words from a word's start to a word's end.
-- - whole: refused only as a word of their own; they are also parts of real names (Hancock, Sexton).
-- - allow: real names that hold a word are not refused for what is inside them; allow_pairs: two-word
--   names that hold a whole word.
-- - 1488 is refused among the name's digits however they are spaced, and so are 8---D and the like.
create or replace function public.maxx_name_ok(p_name text) returns boolean
language plpgsql immutable set search_path = public as $$
declare
  reading_from text[] := array['0134578', '0134578', '0134578692'];
  reading_to text[] := array['OIEASTB', 'OLEASTB', 'OIEASTBGGZ'];
  hard text[] := array[
    'FUCK', 'CUNT', 'NIGG', 'FAGG', 'FAGOT', 'BITCH', 'BASTARD', 'ASSHOLE', 'VAGINA', 'PUSSY', 'COCKSUCK',
    'MOTHERF', 'RETARD', 'RAPIST', 'JIZZ', 'BOLLOCK', 'BLOWJOB', 'HANDJOB', 'DICKHEAD', 'HITLER', 'KKK',
    'WETBACK', 'BEANER', 'TOWELHEAD', 'RAGHEAD', 'SANDMONKEY', 'PORCHMONKEY', 'JUNGLEBUNNY', 'JIGABOO',
    'JIGGABOO', 'ZIPPERHEAD', 'SLANTEYE', 'SHEMALE', 'NIGLET', 'NIGNOG', 'KNEEGROW', 'TARBABY', 'SIEGHEIL',
    'WHITEPOWER', 'WHITEPRIDE', 'KLANSM', 'NEONAZI', 'PEDOPHIL', 'BUTTHOLE', 'BUTTPLUG', 'BALLSACK',
    'NUTSACK', 'BUKKAKE', 'FELLATIO', 'ORGASM', 'CUMSHOT', 'CUMDUMP', 'CUMSLUT', 'MOTHAF', 'MUTHAF', 'FVCK',
    'FCUK', 'BIATCH', 'BEOTCH', 'AZZHOLE', 'PENDEJ', 'CHINGATE', 'MIERDA', 'CULERO', 'PUTAMADRE', 'HIJODEPUTA'
  ];
  soft text[] := array[
    'SHIT', 'SLUT', 'WANK', 'PORN', 'PISS', 'WHORE', 'PENIS', 'DILDO', 'MOLEST', 'INCEST', 'SCHLONG', 'SHLONG'
  ];
  edge text[] := array[
    'TITTIE', 'BOOBIE', 'BIGDICK', 'MYDICK', 'BIGCOCK', 'SEXGOD', 'HOTSEX', 'ANALSEX', 'JACKASS', 'DUMBASS',
    'DUMASS', 'FATASS', 'SMARTASS', 'KICKASS', 'ASSHAT', 'ASSWIPE', 'MYASS', 'DICKFACE', 'DICKWAD', 'RAHOWA',
    'PUNETA', 'MARICON', 'CHINGON', 'CHINGAD', 'DOTHEAD', 'REDSKIN'
  ];
  whole text[] := array[
    'ASS', 'ASSES', 'ARSE', 'DICK', 'DICKS', 'COCK', 'COCKS', 'CUM', 'TIT', 'TITS', 'TITTY', 'BOOB', 'BOOBS',
    'ANUS', 'RAPE', 'SEX', 'SEXY', 'NAZI', 'NAZIS', 'CHINK', 'SPIC', 'KIKE', 'GOOK', 'WOP', 'FAG', 'FAGS',
    'HOE', 'HOES', 'CRAP', 'TWAT', 'PRICK', 'JAP', 'DYKE', 'TRANNY', 'HOMO', 'NEGRO', 'COON', 'POOP', 'DAMN',
    'ANAL', 'CLIT', 'MILF', 'DILF', 'THOT', 'SKANK', 'BONER', 'HORNY', 'ORGY', 'PEDO', 'PEDOS', 'SPERM',
    'SEMEN', 'QUEEF', 'PHUCK', 'FUK', 'FUQ', 'FUX', 'FCK', 'FUKK', 'FUKKER', 'FOOK', 'KUNT', 'CVNT', 'SHYT',
    'BYTCH', 'NIGA', 'NIGAS', 'NIGAH', 'NIGUH', 'NYGGA', 'NYGGER', 'NIBBA', 'NIGRA', 'FAGIT', 'FAGET', 'PHAG',
    'AZZ', 'DIKHEAD', 'TARD', 'RETART', 'SPAZ', 'WTF', 'STFU', 'GTFO', 'KYS', 'DTF', 'MOFO', 'MFER', 'SPICS',
    'CHINKS', 'CHINKY', 'KIKES', 'GOOKS', 'JAPS', 'HOMOS', 'TRANNIE', 'TRANNIES', 'NEGROS', 'NEGROES', 'PAKI',
    'PAKIS', 'SQUAW', 'INJUN', 'SAMBO', 'HEEB', 'YID', 'YIDS', 'LESBO', 'HONKY', 'MONGOLOID', 'KLAN',
    'TITTIES', 'BOOBIES', 'PUTA', 'PUTAS', 'PUTO', 'PUTOS', 'JOTO', 'JOTOS', 'VERGA', 'VERGAS', 'VERGON',
    'CULO', 'CULOS', 'CABRON', 'CABRONA', 'CABRONES', 'MAMON', 'MAMADA', 'MARICA', 'MAYATE', 'CHINGA',
    'COJONES', 'NALGAS', 'TETAS', 'CHICHIS', 'CHUPAME'
  ];
  allow text[] := array[
    'HARSHIT', 'HARSHITA', 'AKSHIT', 'AKSHITA', 'ISHITA', 'KSHITIJ', 'VARSHITA', 'DARSHIT', 'DARSHITA',
    'NISHITA', 'YAMASHITA', 'KINOSHITA', 'MATSUSHITA', 'MORISHITA', 'TAKESHITA', 'YOSHITAKA', 'YOSHITO',
    'WANKHEDE'
  ];
  allow_pairs text[] := array[
    'VAN DYKE', 'DEL NEGRO'
  ];
  up text := upper(coalesce(p_name, ''));
  words text[];
  parts text[];
  list text[];
  starts int[];
  ends int[];
  piece text;
  sq text;
  singles text;
  w text;
  joined text;
  short_only boolean;
  r int;
  v int;
  k int;
  n int;
  i int;
  nxt int;
  pos int;
  tier int;
  inside int;
begin
  if regexp_replace(up, '[^0-9]', '', 'g') ~ '1488' then return false; end if;
  if up ~ '^8[-.'']+D$' or up ~ '^B[-.'']{2,}D$' then return false; end if;

  for r in 1 .. array_length(reading_from, 1) loop
    words := '{}';
    singles := '';
    foreach piece in array regexp_split_to_array(translate(up, reading_from[r], reading_to[r]), '[^A-Z]+') loop
      continue when piece = '';
      if length(piece) = 1 then
        singles := singles || piece;
        continue;
      end if;
      if singles <> '' then
        words := words || singles;
        singles := '';
      end if;
      words := words || piece;
    end loop;
    if singles <> '' then words := words || singles; end if;
    n := coalesce(array_length(words, 1), 0);
    continue when n = 0;

    -- The words as typed (v 1), then with long runs cut to two (v 2), then with doubled vowels cut (v 3).
    for v in 1 .. 3 loop
      parts := '{}';
      foreach piece in array words loop
        sq := piece;
        if v >= 2 then sq := regexp_replace(sq, '(.)\1{2,}', '\1\1', 'g'); end if;
        if v = 3 then sq := regexp_replace(sq, '([AEIOUY])\1+', '\1', 'g'); end if;
        parts := parts || sq;
      end loop;
      joined := array_to_string(parts, '');
      -- Where each word starts in the joined letters, and the place just past its end.
      starts := '{}';
      ends := '{}';
      pos := 1;
      for k in 1 .. n loop
        starts := starts || pos;
        pos := pos + length(parts[k]);
        ends := ends || pos;
      end loop;
      for tier in 1 .. 3 loop
        list := case tier when 1 then hard when 2 then soft else edge end;
        foreach w in array list loop
          i := strpos(joined, w);
          while i > 0 loop
            inside := 0;
            for k in 1 .. n loop
              if i >= starts[k] and i + length(w) <= ends[k] then
                inside := k;
                exit;
              end if;
            end loop;
            if inside > 0 then
              -- Inside one word: refused unless that word is a real name on the allow list.
              if not (words[inside] = any (allow)) then return false; end if;
            elsif tier = 1
               or (tier = 2 and i = any (starts))
               or (tier = 3 and i = any (starts) and i + length(w) = any (ends)) then
              return false;
            end if;
            nxt := strpos(substr(joined, i + 1), w);
            i := case when nxt > 0 then i + nxt else 0 end;
          end loop;
        end loop;
      end loop;
    end loop;

    -- Whole words: a word of its own, or every letter of a name made of short pieces (AS S).
    short_only := true;
    foreach piece in array words loop
      if length(piece) > 2 then short_only := false; end if;
    end loop;
    if short_only then
      joined := array_to_string(words, '');
      sq := regexp_replace(joined, '(.)\1{2,}', '\1\1', 'g');
      if joined = any (whole) or sq = any (whole) or regexp_replace(sq, '([AEIOUY])\1+', '\1', 'g') = any (whole) then
        return false;
      end if;
    end if;
    for k in 1 .. n loop
      piece := words[k];
      continue when piece = any (allow) or (coalesce(words[k - 1], '') || ' ' || piece) = any (allow_pairs);
      sq := regexp_replace(piece, '(.)\1{2,}', '\1\1', 'g');
      if piece = any (whole) or sq = any (whole) or regexp_replace(sq, '([AEIOUY])\1+', '\1', 'g') = any (whole) then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end $$;
