// Exports every level's restrictions and quests, plus the top-50 cutoffs of the game's second
// ("bare") semantic set, by running the installed game's own code offline. See extract_game_data.ps1.
//
// Output (in <out>):
//   levels.bin.gz         'TOBL' u32(json_len) json [levels...]
//   semantic_bare.bin.gz  'TOBB' u32(json_len) json [pad to 4] host_vecs q_vecs a_vecs [pad] t50_q t50_a
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

static class ExtractLevels
{
    const BindingFlags F = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance;
    static Assembly game;
    static Type T(string n) { return game.GetType("SticksAndStones." + n, true); }
    static object Inner(Exception e) { while (e.InnerException != null) e = e.InnerException; return e; }

    static string Esc(string s)
    {
        var b = new StringBuilder("\"");
        foreach (char c in s)
            if (c == '"' || c == '\\') b.Append('\\').Append(c);
            else if (c < 32 || c > 126) b.Append("\\u").Append(((int)c).ToString("x4"));
            else b.Append(c);
        return b.Append('"').ToString();
    }
    static string Arr(IEnumerable<string> xs) { return "[" + string.Join(",", xs.Select(Esc)) + "]"; }

    static void Save(string path, byte[] data)
    {
        using (var f = File.Create(path))
        using (var g = new GZipStream(f, CompressionLevel.Optimal)) g.Write(data, 0, data.Length);
        Console.WriteLine("Wrote " + Path.GetFileName(path) + " " + (new FileInfo(path).Length / 1e6).ToString("0.0") + " MB");
    }

    static int Main(string[] a)
    {
        string managed = a[0], dataDir = a[1], outDir = a[2];
        game = Assembly.LoadFrom(Path.Combine(managed, "Assembly-CSharp.dll"));
        string sa = Path.Combine(dataDir, "StreamingAssets");
        // units.json is one object per unit: {"word": "...", "kind": "...", ...}
        var kinds = new Dictionary<string, string>();
        foreach (Match m in Regex.Matches(File.ReadAllText(Path.Combine(sa, "units.json")), "\"word\"\\s*:\\s*\"([^\"]+)\"\\s*,\\s*\"kind\"\\s*:\\s*\"([A-Z_]+)\""))
            kinds[m.Groups[1].Value.ToLowerInvariant()] = m.Groups[2].Value;
        foreach (var l in File.ReadAllLines(Path.Combine(sa, "blacklist.txt"))) kinds.Remove(l.Trim().ToLowerInvariant());
        Console.WriteLine(kinds.Count + " units");
        try
        {
            if (a.Length < 4 || a[3] != "semantic") Levels(kinds, sa, outDir);
            if (a.Length < 4 || a[3] != "levels") Bare(kinds, dataDir, outDir);
            return 0;
        }
        catch (Exception e) { Console.WriteLine(Inner(e)); return 1; }
    }

    static void Levels(Dictionary<string, string> kinds, string sa, string outDir)
    {
        Type lmT = T("Meta.LevelMods"), ctxT = T("Meta.LevelContext"), qT = T("Sim.Quests"), kT = qT.GetNestedType("Kind", F), questT = qT.GetNestedType("Quest", F);
        // Fill the databases the quest code looks words up in (the game loads them through Unity).
        Type defT = T("Data.UnitDef");
        var byWordF = T("Data.UnitDatabase").GetField("_byWord", F);
        var byWord = (IDictionary)Activator.CreateInstance(byWordF.FieldType);
        foreach (var kv in kinds)
        {
            object u = Activator.CreateInstance(defT);
            defT.GetField("word").SetValue(u, kv.Key); defT.GetField("kind").SetValue(u, kv.Value);
            byWord[kv.Key] = u;
        }
        byWordF.SetValue(null, byWord);
        var dF = T("Data.DefinitionDatabase").GetField("_byWord", F);
        var defs = (IDictionary)Activator.CreateInstance(dF.FieldType);
        object tup = Activator.CreateInstance(dF.FieldType.GetGenericArguments()[1]);
        foreach (Match m in Regex.Matches(File.ReadAllText(Path.Combine(sa, "definitions.json")), "\"w\"\\s*:\\s*\"([^\"]+)\"")) defs[m.Groups[1].Value.ToLowerInvariant()] = tup;
        dF.SetValue(null, defs);
        var cwF = T("Data.CursedWords").GetField("_words", F);
        object cw = cwF.GetValue(null);
        if (cw == null) { cw = Activator.CreateInstance(cwF.FieldType); cwF.SetValue(null, cw); }
        string[] pool = File.ReadAllLines(Path.Combine(sa, "definition_quest_words.txt")).Select(x => x.Trim().ToLowerInvariant()).Where(x => x.Length > 0 && x[0] != '#').ToArray();
        qT.GetField("_definitionWords", F).SetValue(null, pool);
        string[] goals = (string[])qT.GetField("EightLetterWords", F).GetValue(null);

        Array majors = (Array)qT.GetField("MajorKinds", F).GetValue(null), minors = (Array)qT.GetField("MinorKinds", F).GetValue(null);
        string[] majorNames = majors.Cast<object>().Select(x => x.ToString()).ToArray(), minorNames = minors.Cast<object>().Select(x => x.ToString()).ToArray();
        int majorSalt = (int)qT.GetField("MajorSalt", F).GetRawConstantValue(), questSalt = (int)qT.GetField("QuestSalt", F).GetRawConstantValue(), rewardSalt = (int)qT.GetField("RewardSalt", F).GetRawConstantValue();
        MethodInfo forM = lmT.GetMethod("For", F), seedM = ctxT.GetMethod("StableSeed", F), elig = qT.GetMethod("EligibleKind", F), eligList = qT.GetMethod("EligibleList", F), make = qT.GetMethod("MakeQuest", F), roll = qT.GetMethod("RollMinorStat", F);
        MethodInfo shuf1 = qT.GetMethods(F).First(x => x.Name == "Shuffle" && x.GetParameters().Length == 1), shuf2 = qT.GetMethods(F).First(x => x.Name == "Shuffle" && x.GetParameters().Length == 2);
        FieldInfo seedWord = ctxT.GetField("SeedWord", F), ctxSeed = ctxT.GetField("Seed", F), cacheF = lmT.GetField("_cache", F), cacheW = lmT.GetField("_cacheWord", F), has = lmT.GetField("_has", F), cacheT = lmT.GetField("_cacheTut", F);
        FieldInfo descF = lmT.GetField("Descriptions", F), rngF = qT.GetField("_rng", F), rewF = qT.GetField("_rewardRng", F);
        FieldInfo fKind = questT.GetField("kind", F), fTarget = questT.GetField("target", F), fLetter = questT.GetField("letter", F), fWord = questT.GetField("word", F);
        MethodInfo facM = ctxT.GetMethod("FactionOf", F), terM = ctxT.GetMethod("TerrainOf", F);
        Type facT = game.GetTypes().First(t => t.IsEnum && t.Name == "Faction");
        Func<Type, IEnumerable<string>> names = t => Enumerable.Range(0, Enum.GetValues(t).Length).Select(i => Enum.GetName(t, i));
        Type listT = typeof(List<>).MakeGenericType(kT);

        var words = kinds.Where(k => (k.Value == "TOWER" || k.Value == "HARVESTER") && k.Key.Length >= 3 && k.Key.All(c => c >= 'a' && c <= 'z')).Select(k => k.Key).OrderBy(x => x, StringComparer.Ordinal).ToArray();
        var descIx = new Dictionary<string, int>(); var descs = new List<string>();
        var ruleOf = new Dictionary<string, string>();
        var body = new MemoryStream(); var w = new BinaryWriter(body);
        // Exact chance of the "#% of drawn tiles become" rule on Void levels, whose starting letters are fixed (the text is rounded).
        var curse = new List<string>(); FieldInfo diffF = lmT.GetField("Difficulty", F), curseF = lmT.GetField("CurseChance", F);
        cacheT.SetValue(null, false);
        foreach (string word in words)
        {
            string up = word.ToUpperInvariant();
            int seed = (int)seedM.Invoke(null, new object[] { up });
            object lm = forM.Invoke(null, new object[] { up });
            seedWord.SetValue(null, up); ctxSeed.SetValue(null, seed);
            cacheF.SetValue(null, lm); cacheW.SetValue(null, up); has.SetValue(null, true);
            var ds = ((IEnumerable)descF.GetValue(lm)).Cast<string>().ToList();
            float cc = (float)curseF.GetValue(lm);
            if (cc > 0 && diffF.GetValue(lm).ToString() == "Void") curse.Add(Esc(word) + ":" + ((double)cc).ToString("R", System.Globalization.CultureInfo.InvariantCulture));
            w.Write((byte)ds.Count);
            foreach (string d in ds)
            {
                int ix; if (!descIx.TryGetValue(d, out ix)) { ix = descs.Count; descIx[d] = ix; descs.Add(d); }
                w.Write((ushort)ix);
            }
            w.Write((byte)((int)facM.Invoke(null, new object[] { seed }) | Convert.ToInt32(terM.Invoke(null, new object[] { seed })) << 4));
            // Major quest: same steps as Quests.Init. HOLD quests also need enough of that resource on the
            // map, which only the running game knows, so they are written as candidates before the fallback.
            var rng = new Random((seed ^ majorSalt) & int.MaxValue);
            var order = (IList)Activator.CreateInstance(listT); foreach (object k in majors) order.Add(k);
            shuf2.Invoke(null, new object[] { order, rng });
            var cand = new List<object>();
            foreach (object k in order)
            {
                bool hold = k.ToString().StartsWith("Hold");
                if (!hold && !(bool)elig.Invoke(null, new object[] { k, lm })) continue;
                object q = make.Invoke(null, new object[] { k, true, lm, rng });
                if (q == null) continue;
                cand.Add(q);
                if (!hold) break;
            }
            w.Write((byte)cand.Count);
            foreach (object q in cand)
            {
                w.Write((byte)Array.IndexOf(majorNames, fKind.GetValue(q).ToString()));
                object l = fLetter.GetValue(q); string ls = l == null ? "" : l.ToString();
                w.Write((byte)(ls.Length > 0 && ls[0] != '\0' ? ls[0] : 0));
                w.Write((ushort)(int)fTarget.GetValue(q));
            }
            // Minor quests appear in this fixed order (the first two start active).
            rngF.SetValue(null, new Random((seed ^ questSalt) & int.MaxValue));
            rewF.SetValue(null, new Random((seed ^ rewardSalt) & int.MaxValue));
            object mo = eligList.Invoke(null, new object[] { minors, lm });
            shuf1.Invoke(null, new object[] { mo });
            byte goal = 255; ushort myst = 65535; var seq = new List<byte>();
            foreach (object k in (IList)mo)
            {
                object q = make.Invoke(null, new object[] { k, false, lm, null });
                if (q == null) continue;
                int stat = Convert.ToInt32(roll.Invoke(null, null));
                string n = k.ToString(), gw = (string)fWord.GetValue(q);
                if (n == "SpecificWord") goal = (byte)Array.IndexOf(goals, gw);
                if (n == "DefinitionWord") myst = (ushort)Array.IndexOf(pool, gw);
                seq.Add((byte)(Array.IndexOf(minorNames, n) | stat << 4));
            }
            w.Write(goal); w.Write(myst); w.Write((byte)seq.Count); w.Write(seq.ToArray());
        }
        string json = "{\"version\":2,\"factions\":" + Arr(names(facT)) + ",\"terrains\":" + Arr(names(terM.ReturnType)) + ",\"count\":" + words.Length + ",\"descs\":" + Arr(descs) + ",\"majors\":" + Arr(majorNames) + ",\"minors\":" + Arr(minorNames)
            + ",\"goals\":" + Arr(goals) + ",\"mystery\":" + Arr(pool) + ",\"curse\":{" + string.Join(",", curse) + "},\"words\":" + Esc(string.Join(" ", words)) + "}";
        byte[] j = Encoding.UTF8.GetBytes(json);
        var o = new MemoryStream(); var ow = new BinaryWriter(o);
        ow.Write(Encoding.ASCII.GetBytes("TOBL")); ow.Write(j.Length); ow.Write(j); ow.Write(body.ToArray());
        // Definitions the MYSTERY WORD search uses: 4-5 letter words from the quest's word list.
        var js = new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        var dd = new Dictionary<string, string>(); var want = new HashSet<string>(pool.Where(x => x.Length >= 4 && x.Length <= 5 && kinds.ContainsKey(x)));
        foreach (Dictionary<string, object> e in (IEnumerable)((Dictionary<string, object>)js.DeserializeObject(File.ReadAllText(Path.Combine(sa, "definitions.json"))))["defs"])
        { string k = ((string)e["w"]).ToLowerInvariant(); if (want.Contains(k)) dd[k] = (string)e["d"]; }
        File.WriteAllText(Path.Combine(outDir, "mystery_defs.json"), "{" + string.Join(",", dd.OrderBy(x => x.Key, StringComparer.Ordinal).Select(x => Esc(x.Key) + ":" + Esc(x.Value))) + "}", new UTF8Encoding(false));
        Console.WriteLine(dd.Count + " mystery definitions");
        Console.WriteLine(words.Length + " levels, " + descs.Count + " restriction texts");
        Save(Path.Combine(outDir, "levels.bin.gz"), o.ToArray());
    }

    static void Bare(Dictionary<string, string> kinds, string dataDir, string outDir)
    {
        byte[] d = File.ReadAllBytes(Path.Combine(dataDir, "resources.assets"));
        byte[] name = Encoding.ASCII.GetBytes("semantic_vectors_bare");
        int padded = (name.Length + 3) & ~3, at = -1;
        for (int i = 4; i < d.Length - 64 && at < 0; i++)
        {
            if (d[i] != name[0] || BitConverter.ToInt32(d, i - 4) != name.Length) continue;
            int k = 0; while (k < name.Length && d[i + k] == name[k]) k++;
            if (k == name.Length) at = i + padded + 4;
        }
        if (at < 0) throw new Exception("semantic_vectors_bare not found");
        bool flags = d[at + 3] == (byte)'2'; int n = BitConverter.ToInt32(d, at + 4), dims = BitConverter.ToInt32(d, at + 8), p = at + 12;
        var ws = new List<string>[] { new List<string>(), new List<string>(), new List<string>() };
        var vs = new List<int>[] { new List<int>(), new List<int>(), new List<int>() };
        for (int i = 0; i < n; i++)
        {
            int wl = d[p++]; string w = Encoding.UTF8.GetString(d, p, wl).ToLowerInvariant(); p += wl;
            int fl = flags ? d[p++] : 1; string k;
            if (kinds.TryGetValue(w, out k))
            {
                int g = k == "MODIFIER_QUALITY" ? 1 : k == "MODIFIER_ACTION" ? 2 : 0;
                if (g == 0 || (fl & 1) != 0) { ws[g].Add(w); vs[g].Add(p); }
            }
            p += dims;
        }
        Console.WriteLine("bare: " + ws[0].Count + " hosts, " + ws[1].Count + " quality mods, " + ws[2].Count + " action mods, " + dims + " dims");
        int nh = ws[0].Count; var cut = new short[2][];
        for (int g = 1; g <= 2; g++)
        {
            int nm = vs[g].Count; var c = new short[nh]; var mat = new short[nm * dims];
            for (int i = 0; i < nm; i++) for (int x = 0; x < dims; x++) mat[i * dims + x] = (sbyte)d[vs[g][i] + x];
            Parallel.For(0, nh, () => new int[1 << 16], (h, st, hist) =>
            {
                // Histogram of dot products (|dot| < 2^15 for these vectors), then walk down to the 50th best.
                Array.Clear(hist, 0, hist.Length); int hv = vs[0][h];
                var q = new short[dims]; for (int x = 0; x < dims; x++) q[x] = (sbyte)d[hv + x];
                for (int i = 0, o = 0; i < nm; i++, o += dims)
                {
                    int s = 0;
                    for (int x = 0; x < dims; x += 4) s += q[x] * mat[o + x] + q[x + 1] * mat[o + x + 1] + q[x + 2] * mat[o + x + 2] + q[x + 3] * mat[o + x + 3];
                    hist[s + 32768]++;
                }
                int left = Math.Min(50, nm), b = 65535; while ((left -= hist[b]) > 0) b--;
                c[h] = (short)(b - 32768); return hist;
            }, hist => { });
            cut[g - 1] = c; Console.WriteLine("  cutoffs " + g + "/2 done");
        }
        string json = "{\"version\":1,\"dims\":" + dims + ",\"full_n\":50,\"host_words\":" + Esc(string.Join(" ", ws[0])) + ",\"q_words\":" + Esc(string.Join(" ", ws[1])) + ",\"a_words\":" + Esc(string.Join(" ", ws[2])) + "}";
        byte[] j = Encoding.UTF8.GetBytes(json); var m = new MemoryStream(); var bw = new BinaryWriter(m);
        bw.Write(Encoding.ASCII.GetBytes("TOBB")); bw.Write(j.Length); bw.Write(j); while (m.Length % 4 != 0) bw.Write((byte)0);
        for (int g = 0; g < 3; g++) foreach (int v in vs[g]) bw.Write(d, v, dims);
        while (m.Length % 4 != 0) bw.Write((byte)0);
        foreach (var c in cut) foreach (short s in c) bw.Write(s);
        Save(Path.Combine(outDir, "semantic_bare.bin.gz"), m.ToArray());
    }
}
