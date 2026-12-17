#!/usr/bin/env python3
"""Write the demo vault the product page runs on (site/demo-vault/).

Everything here is invented: a student called Alex with a B.Sc. in biology and an M.Sc. in ecology.
Dates are written as {{d-3}} / {{d+10}} (days from today); the page fills them in when it loads,
so the demo always looks current. Run: python3 site/demo_vault.py
"""
import json
import shutil
from pathlib import Path

OUT = Path(__file__).resolve().parent / "demo-vault"
BSC, MSC = "B.Sc. Biology", "M.Sc. Ecology"


def d(n):
    return "{{d%+d}}" % n


# course name -> degree, semester folder, semester key, semester no, extra frontmatter
COURSES = {
    "Introduction to Ecology": (BSC, "Semester 1 (WS 2022-23)", "2022-WS", 1, {}),
    "Evolutionary Biology": (BSC, "Semester 2 (SS 2023)", "2023-SS", 2, {}),
    "Biostatistics": (BSC, "Semester 3 (WS 2023-24)", "2023-WS", 3, {}),
    "Animal Physiology": (BSC, "Semester 4 (SS 2024)", "2024-SS", 4, {}),
    "Community Ecology": (MSC, "Semester 1 (WS 2025-26)", "2025-WS", 1, {}),
    "Statistical Modelling": (MSC, "Semester 2 (SS 2026)", "2026-SS", 2, {}),
    "Population Ecology": (MSC, "Semester 3 (WS 2026-27)", "2026-WS", 3, {"current": True, "exam_date": d(24)}),
    "Conservation Biology": (MSC, "Semester 3 (WS 2026-27)", "2026-WS", 3, {"current": True, "exam_date": d(38)}),
}

# lecture: (course, no, title, days ago, processed, topics)
LECTURES = [
    ("Introduction to Ecology", 2, "Populations", -1500, True, ["Exponential growth", "Carrying capacity"]),
    ("Introduction to Ecology", 5, "Species interactions", -1480, True, ["Ecological niche", "Competitive exclusion"]),
    ("Introduction to Ecology", 9, "Ecosystems", -1450, True, ["Trophic cascade", "Succession"]),
    ("Evolutionary Biology", 1, "Selection", -1290, True, ["Natural selection", "Life-history trade-offs"]),
    ("Evolutionary Biology", 4, "Population genetics", -1270, True, ["Hardy–Weinberg equilibrium", "Genetic drift", "Founder effect"]),
    ("Evolutionary Biology", 8, "Social behaviour", -1240, True, ["Kin selection"]),
    ("Biostatistics", 3, "Likelihood", -1090, True, ["Maximum likelihood"]),
    ("Biostatistics", 6, "Linear models", -1070, True, ["Generalized linear models", "Overdispersion"]),
    ("Biostatistics", 10, "Field methods", -1040, True, ["Mark–recapture"]),
    ("Animal Physiology", 2, "Energy", -900, True, ["Metabolic scaling", "Q10 temperature coefficient"]),
    ("Animal Physiology", 5, "Heat", -880, True, ["Thermoregulation"]),
    ("Animal Physiology", 7, "Water and salt", -860, True, ["Osmoregulation"]),
    ("Community Ecology", 2, "Competition", -420, True, ["Lotka–Volterra competition", "Keystone species"]),
    ("Community Ecology", 5, "Islands", -400, True, ["Island biogeography", "Species–area relationship"]),
    ("Community Ecology", 8, "Diversity", -380, True, ["Biodiversity indices"]),
    ("Statistical Modelling", 2, "Model choice", -230, True, ["AIC model selection"]),
    ("Statistical Modelling", 4, "Curves", -215, True, ["Nonlinear regression"]),
    ("Population Ecology", 3, "Life tables", -40, True, ["r and K selection"]),
    ("Population Ecology", 5, "Metapopulations", -26, True, ["Metapopulation", "Effective population size"]),
    ("Population Ecology", 6, "Predators and prey", -12, True, ["Predator–prey cycles", "Allee effect"]),
    ("Population Ecology", 7, "Density dependence", -5, True, ["Logistic growth", "Density dependence", "Maximum sustainable yield"]),
    ("Population Ecology", 8, "Harvesting", 0, False, []),
    ("Conservation Biology", 2, "Small populations", -19, True, ["Minimum viable population"]),
    ("Conservation Biology", 4, "Landscapes", -8, True, ["Habitat fragmentation"]),
    ("Conservation Biology", 5, "Protected areas", -2, False, []),
]

# card: (courses, related, one line, core truths, review (count, last score, due offset, interval) or None, interest, frontier)
CARDS = {
    "Exponential growth": (["Introduction to Ecology"], ["Logistic growth", "Carrying capacity"], "With unlimited resources a population grows in proportion to its own size.",
        ["dN/dt = rN: the growth rate is proportional to N.", "Doubling time is ln 2 / r.", "It only holds while resources are not limiting."], (4, 13, 21, 34), "normal", False),
    "Carrying capacity": (["Introduction to Ecology", "Population Ecology"], ["Logistic growth", "Density dependence", "Maximum sustainable yield"], "K is the largest population a habitat can hold for good.",
        ["K is set by the scarcest resource.", "At K, births equal deaths.", "K changes when the habitat changes."], (3, 11, 0, 12), "normal", False),
    "Ecological niche": (["Introduction to Ecology"], ["Competitive exclusion", "Lotka–Volterra competition"], "The set of conditions and resources a species needs to persist.",
        ["The fundamental niche is where a species could live; the realised niche is where it does.", "Competition shrinks the realised niche."], (2, 9, -3, 6), "normal", False),
    "Competitive exclusion": (["Introduction to Ecology", "Community Ecology"], ["Ecological niche", "Lotka–Volterra competition"], "Two species on one limiting resource cannot coexist for long.",
        ["Complete competitors cannot coexist.", "Coexistence needs niche differences."], (2, 12, 9, 15), "normal", False),
    "Trophic cascade": (["Introduction to Ecology"], ["Keystone species", "Predator–prey cycles"], "A change at the top of a food web ripples down through the levels below.",
        ["Removing a top predator releases its prey and depresses the level below.", "Effects alternate in sign from level to level."], (5, 14, 40, 60), "starred", False),
    "Succession": (["Introduction to Ecology"], ["Habitat fragmentation"], "Communities change in a directional sequence after a disturbance.",
        ["Primary succession starts on bare substrate; secondary after a disturbance.", "Early species change conditions for later ones."], (1, 6, -6, 1), "less", False),
    "Natural selection": (["Evolutionary Biology"], ["Genetic drift", "Life-history trade-offs", "Kin selection"], "Heritable variation in fitness changes trait frequencies over generations.",
        ["Needs variation, heritability and differential reproduction.", "Selection acts on phenotypes, evolution happens in allele frequencies."], (6, 15, 55, 80), "starred", False),
    "Life-history trade-offs": (["Evolutionary Biology", "Population Ecology"], ["r and K selection", "Natural selection"], "Energy spent on one trait cannot be spent on another.",
        ["More offspring means less investment in each.", "Early reproduction costs later survival."], (2, 10, 4, 10), "normal", False),
    "Hardy–Weinberg equilibrium": (["Evolutionary Biology"], ["Genetic drift", "Founder effect"], "Without evolutionary forces, allele and genotype frequencies stay constant.",
        ["p² + 2pq + q² = 1.", "Assumes no selection, mutation, migration or drift and random mating."], (3, 8, -1, 5), "normal", False),
    "Genetic drift": (["Evolutionary Biology", "Population Ecology"], ["Effective population size", "Founder effect", "Hardy–Weinberg equilibrium"], "Random changes in allele frequencies, strongest in small populations.",
        ["Drift is faster when Ne is small.", "It removes variation and can fix harmful alleles."], (2, 11, 2, 8), "normal", False),
    "Founder effect": (["Evolutionary Biology"], ["Genetic drift", "Island biogeography"], "A new population started by a few individuals carries only part of the original variation.",
        ["Founders are a sample, not a copy.", "Rare alleles can become common by chance."], (1, 7, -2, 3), "normal", False),
    "Kin selection": (["Evolutionary Biology"], ["Natural selection"], "Helping relatives can spread genes shared by descent.",
        ["Hamilton's rule: rB > C.", "r is the relatedness between helper and helped."], None, "less", False),
    "Maximum likelihood": (["Biostatistics", "Statistical Modelling"], ["Generalized linear models", "AIC model selection", "Mark–recapture"], "Choose the parameters under which the observed data are most probable.",
        ["Maximise the log-likelihood instead of the likelihood.", "Likelihood ratios compare nested models."], (3, 12, 6, 14), "normal", False),
    "Generalized linear models": (["Biostatistics", "Statistical Modelling"], ["Maximum likelihood", "Overdispersion"], "Linear models with a link function and a non-normal error distribution.",
        ["Counts: Poisson with a log link.", "Proportions: binomial with a logit link."], (4, 13, 15, 25), "normal", False),
    "Overdispersion": (["Biostatistics"], ["Generalized linear models"], "More variance in count data than the model allows.",
        ["Check residual deviance against degrees of freedom.", "Use quasi-Poisson or a negative binomial model."], (2, 7, -4, 4), "normal", False),
    "Mark–recapture": (["Biostatistics", "Population Ecology"], ["Maximum likelihood", "Metapopulation"], "Estimate population size from the share of marked animals in a second catch.",
        ["Lincoln–Petersen: N = M·C / R.", "Assumes a closed population and equal catchability."], (3, 12, 3, 9), "normal", False),
    "Metabolic scaling": (["Animal Physiology"], ["Q10 temperature coefficient", "Thermoregulation"], "Metabolic rate rises with body mass to about the 3/4 power.",
        ["Mass-specific rate falls with size.", "Kleiber's law: B ∝ M^0.75."], (2, 10, 12, 18), "normal", False),
    "Q10 temperature coefficient": (["Animal Physiology"], ["Metabolic scaling", "Thermoregulation"], "How many times faster a rate gets with 10 °C of warming.",
        ["Most biological rates have Q10 of 2 to 3.", "Q10 = (R2/R1)^(10/(T2−T1))."], None, "normal", False),
    "Thermoregulation": (["Animal Physiology"], ["Q10 temperature coefficient", "Metabolic scaling"], "Keeping body temperature within limits through physiology and behaviour.",
        ["Endotherms pay for heat with metabolism.", "Ectotherms move between microclimates."], (1, 9, 1, 3), "normal", False),
    "Osmoregulation": (["Animal Physiology"], [], "Keeping water and salt balance against the surroundings.",
        ["Marine fish drink and excrete salt through the gills.", "Freshwater fish produce large amounts of dilute urine."], None, "ignored", False),
    "Lotka–Volterra competition": (["Community Ecology"], ["Competitive exclusion", "Ecological niche", "Logistic growth"], "Logistic growth for two species, each slowed by the other.",
        ["Competition coefficients α and β translate one species into the other.", "Coexistence when each limits itself more than the other."], (2, 11, 7, 12), "normal", False),
    "Keystone species": (["Community Ecology"], ["Trophic cascade"], "A species with a far larger effect than its abundance suggests.",
        ["Removing it changes the whole community.", "Often a predator, but not always."], (3, 14, 26, 40), "normal", False),
    "Island biogeography": (["Community Ecology"], ["Species–area relationship", "Founder effect", "Habitat fragmentation"], "Species number on an island balances immigration and extinction.",
        ["Large islands: lower extinction.", "Near islands: higher immigration."], (2, 10, 0, 9), "normal", False),
    "Species–area relationship": (["Community Ecology"], ["Island biogeography", "Habitat fragmentation"], "Larger areas hold more species, roughly S = cA^z.",
        ["z is often between 0.15 and 0.35.", "Losing 90 % of an area loses about half its species."], (1, 8, -5, 2), "normal", False),
    "Biodiversity indices": (["Community Ecology"], ["Species–area relationship"], "Numbers that combine richness and evenness.",
        ["Shannon H' = −Σ p ln p.", "Simpson's index weights common species."], None, "normal", False),
    "AIC model selection": (["Statistical Modelling"], ["Maximum likelihood", "Nonlinear regression"], "Rank models by fit penalised for the number of parameters.",
        ["AIC = 2k − 2 ln L.", "Differences under 2 mean similar support."], (2, 12, 11, 16), "normal", False),
    "Nonlinear regression": (["Statistical Modelling"], ["Logistic growth", "AIC model selection"], "Fitting curves that are not linear in their parameters.",
        ["Needs starting values.", "Fit with least squares or maximum likelihood."], (1, 9, -1, 4), "normal", False),
    "r and K selection": (["Population Ecology"], ["Life-history trade-offs", "Logistic growth", "Carrying capacity"], "Life histories tuned for fast growth (r) or for crowded conditions (K).",
        ["r-strategists: many small offspring.", "K-strategists: few, well-provisioned offspring."], (2, 10, 5, 10), "normal", False),
    "Metapopulation": (["Population Ecology"], ["Habitat fragmentation", "Effective population size", "Island biogeography"], "A set of local populations linked by dispersal.",
        ["Patches go extinct and are recolonised.", "Levins: dp/dt = cp(1−p) − ep."], (1, 8, 1, 3), "normal", True),
    "Effective population size": (["Population Ecology"], ["Genetic drift", "Minimum viable population"], "The size of an ideal population that drifts as fast as the real one.",
        ["Ne is usually far below the census size.", "Unequal sex ratios lower Ne."], (1, 11, 4, 5), "normal", False),
    "Predator–prey cycles": (["Population Ecology"], ["Trophic cascade", "Logistic growth", "Allee effect"], "Predator and prey numbers oscillate, the predator lagging behind.",
        ["Peaks of the predator follow peaks of the prey.", "Lotka–Volterra predation gives neutral cycles."], (1, 7, 0, 3), "normal", False),
    "Allee effect": (["Population Ecology", "Conservation Biology"], ["Minimum viable population", "Density dependence"], "At low density, individuals do worse, not better.",
        ["Below a threshold the population declines.", "Causes: mate finding, group defence."], None, "normal", False),
    "Logistic growth": (["Population Ecology"], ["Carrying capacity", "Exponential growth", "Density dependence", "Maximum sustainable yield", "Nonlinear regression"], "Growth slows as the population fills the habitat, an S-shaped curve.",
        ["Per-capita growth falls in a straight line as N rises toward K.", "The curve is S-shaped: fastest growth at K/2.", "At K, births equal deaths."], None, "normal", False),
    "Density dependence": (["Population Ecology"], ["Logistic growth", "Carrying capacity", "Allee effect"], "Birth or death rates that change with population density.",
        ["Negative density dependence regulates populations.", "It is detected as a falling per-capita growth rate."], None, "normal", False),
    "Maximum sustainable yield": (["Population Ecology"], ["Logistic growth", "Carrying capacity"], "The largest catch a population can give year after year.",
        ["Under logistic growth MSY is rK/4, taken at N = K/2.", "Fishing at MSY leaves no margin for error."], None, "normal", False),
    "Minimum viable population": (["Conservation Biology"], ["Effective population size", "Allee effect", "Habitat fragmentation"], "The smallest population likely to survive for a set time.",
        ["Often stated as 95 % survival over 100 years.", "Accounts for demographic, environmental and genetic chance."], None, "starred", False),
    "Habitat fragmentation": (["Conservation Biology"], ["Metapopulation", "Island biogeography", "Species–area relationship"], "Breaking a habitat into smaller, isolated pieces.",
        ["Area loss and isolation act together.", "Edges change conditions inside the remnants."], (1, 10, 6, 6), "normal", False),
}

TOPIC_SOURCE = {t: (c, n, title) for c, n, title, _, _, topics in LECTURES for t in topics}


def lecture_name(course, n, title):
    return f"{course} L{n:02d} - {title}"


def yaml_val(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, list):
        return "[" + ", ".join(json.dumps(x, ensure_ascii=False) for x in v) + "]"
    s = str(v)
    return json.dumps(s, ensure_ascii=False) if s.startswith("[[") or ":" in s else s


def fm(d):
    return "---\n" + "\n".join(f"{k}: {yaml_val(v)}".rstrip() for k, v in d.items()) + "\n---\n"


def write(path, text):
    p = OUT / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    # degrees and courses
    for deg in (BSC, MSC):
        write(f"Degrees/{deg}/{deg}.md", fm({"type": "degree"}) + f"# {deg}\n")
    for c, (deg, sf, sem, no, extra) in COURSES.items():
        lects = [lecture_name(*x[:3]) for x in LECTURES if x[0] == c]
        topics = [t for t, (k, *_r) in CARDS.items() if c in k]
        meta = {"type": "course", "degree": f"[[{deg}]]", "semester": sem, "semester_no": no, "interest": "normal",
                "language": "en", "source": "obsidian", "processed": not extra.get("current", False), **extra}
        body = f"# {c}\n\n## Lectures\n\n" + "".join(f"- [[{l}]]\n" for l in lects) + "\n## Topics\n\n" + "".join(f"- [[{t}]]\n" for t in topics)
        write(f"Degrees/{deg}/{sf}/{c}/{c}.md", fm(meta) + body)
    # lectures
    for c, n, title, ago, processed, topics in LECTURES:
        deg, sf, sem, no, _ = COURSES[c]
        name = lecture_name(c, n, title)
        meta = {"type": "lecture", "degree": f"[[{deg}]]", "semester": sem, "semester_no": no, "course": f"[[{c}]]",
                "lecture": n, "date": d(ago), "slides": [], "topics": [f"[[{t}]]" for t in topics], "language": "en",
                "source": "obsidian", "status": "done" if processed else "draft", "processed": processed}
        if processed:
            meta["processed_on"] = d(ago + 2)
        if name == lecture_name("Population Ecology", 8, "Harvesting"):
            notes = ("- yield = what you take out, growth = what comes back\n- surplus production biggest at K/2 (why? → logistic)\n"
                     "- ! fishing at MSY = no margin for error\n- ? does MSY hold with age structure\n- quota vs effort control\n")
        elif processed:
            notes = "".join(f"- {CARDS[t][3][0]}\n" for t in topics) or "- \n"
        else:
            notes = "- reserves work best when large and connected\n- spillover → fishing gets better at the edge\n- ? how big is big enough\n"
        body = f"# {title}\n\n## Notes\n\n{notes}\n## Summary\n\n"
        if processed:
            body += f"> [!abstract] Summary\n> {' '.join(CARDS[t][2] for t in topics)}\n"
        body += "\n## Key terms\n\n\n## Seed cards\n\n\n## Slides digest\n\n_Filled in when the lecture is processed._\n"
        write(f"Degrees/{deg}/{sf}/{c}/{name}.md", fm(meta) + body)
    # topic cards
    for t, (courses, related, one, truths, rev, interest, frontier) in CARDS.items():
        src = TOPIC_SOURCE.get(t)
        intro = f"[[{lecture_name(*src)}]]" if src else ""
        also = [f"[[{lecture_name(*x[:3])}]]" for x in LECTURES if t in x[5] and x[:3] != src]
        cnt, score, due, interval = rev if rev else (0, None, None, 0)
        created = d(([x[3] for x in LECTURES if t in x[5]] or [-30])[0] + 2)
        meta = {"type": "topic", "aliases": [], "introduced_in": intro, "also_in": also, "courses": [f"[[{c}]]" for c in courses],
                "projects": [], "related": [f"[[{r}]]" for r in related], "origin": "course", "interest": interest,
                "review_due": d(due) if due is not None else None, "review_interval_days": interval,
                "review_last_score": score, "review_count": cnt, "created": created}
        if rev:
            meta["review_last"] = d(due - interval)
        if frontier:
            meta["frontier"] = True
        body = (f"# {t}\n\n**In one line:** {one}\n\n## Core truths\n\n" + "".join(f"- {x}\n" for x in truths)
                + "\n## Where I met it\n\n" + (f"- {intro}\n" if intro else "") + "".join(f"- {a}\n" for a in also)
                + "\n## Connections\n\n" + "".join(f"- [[{r}]]\n" for r in related)
                + "\n## Sessions\n\n_Linked session files appear in backlinks._\n")
        write(f"Topics/{t}.md", fm(meta) + body)
    # sessions: a few weeks of reviews
    plan = [(-1, "queue", "chain", ["Carrying capacity", "Logistic growth", "Maximum sustainable yield"], 38, 10.7),
            (-2, "queue", "hub", ["Genetic drift", "Effective population size", "Founder effect", "Hardy–Weinberg equilibrium"], 46, 9.5),
            (-3, "deep-dive", "hub", ["Trophic cascade", "Keystone species", "Predator–prey cycles"], 31, 12.3),
            (-5, "queue", "chain", ["Maximum likelihood", "Generalized linear models", "Overdispersion"], 42, 10.0),
            (-6, "exam", "", ["Metapopulation", "Mark–recapture", "r and K selection"], 55, 9.3),
            (-8, "queue", "hub", ["Island biogeography", "Species–area relationship", "Habitat fragmentation"], 40, 9.7),
            (-9, "recap", "", ["Predator–prey cycles", "Allee effect"], 22, 8.5),
            (-11, "queue", "chain", ["Ecological niche", "Competitive exclusion", "Lotka–Volterra competition"], 44, 10.7),
            (-13, "edge", "", ["Metapopulation"], 28, 11.0),
            (-15, "queue", "hub", ["Natural selection", "Life-history trade-offs", "Kin selection"], 39, 12.0),
            (-18, "queue", "chain", ["Metabolic scaling", "Thermoregulation", "Q10 temperature coefficient"], 35, 9.0),
            (-20, "queue", "hub", ["Exponential growth", "Carrying capacity", "Succession"], 41, 9.3),
            (-23, "deep-dive", "hub", ["AIC model selection", "Maximum likelihood", "Nonlinear regression"], 33, 11.3)]
    for ago, kind, structure, topics, minutes, avg in plan:
        title = {"queue": "Review", "deep-dive": f"Deep dive · {topics[0]}", "exam": "Exam prep · Population Ecology",
                 "recap": "Recap", "edge": f"Edge · {topics[0]}"}[kind]
        meta = {"type": "session", "date": d(ago), "kind": kind, "structure": structure or None, "topics": [f"[[{t}]]" for t in topics],
                "started": d(ago) + "T08:10", "status": "complete", "score_avg": avg, "ended": d(ago) + "T09:00", "minutes": minutes}
        meta = {k: v for k, v in meta.items() if v is not None}
        scores = [max(3, min(15, round(avg + (i % 3 - 1) * 2))) for i in range(len(topics))]
        body = (f"# {title}\n\n_{kind} session · {d(ago)}_\n\n## Cards\n\n" + "".join(f"- [[{t}]]\n" for t in topics)
                + "\n## Log\n\n### Part 1 · warm-up\n\nQuestions and answers of the session.\n\n## Scores\n\n| Card | Points |\n|---|---|\n"
                + "".join(f"| [[{t}]] | {s} |\n" for t, s in zip(topics, scores)) + "\n## Summary\n\nSolid on the mechanisms; revisit the numbers.\n")
        write(f"Sessions/{d(ago)} {title}.md", fm(meta) + body)
    # thesis (thesis mode is switched on by the tour)
    tdir = f"Degrees/{MSC}/Thesis"
    write(f"{tdir}/Thesis.md", fm({"type": "thesis", "title": "Dispersal and persistence in a fragmented meadow metapopulation", "start": d(-40), "submission": d(150)}) + "# Thesis\n")
    secs = [("Introduction", 1, -40, 20, ["Read the core papers", "Outline the questions", "Draft the opening"], 2),
            ("Methods", 2, -10, 45, ["Describe the study sites", "Write the model section", "Explain the survey design"], 1),
            ("Results", 3, 30, 100, ["Fit the occupancy models", "Make the figures", "Write the results text"], 0),
            ("Discussion", 4, 90, 140, ["Compare with other systems", "Limits of the study", "Conclusion"], 0)]
    for name, order, start, dl, todos, done in secs:
        meta = {"type": "thesis-section", "id": name.lower(), "order": order, "start": d(start), "deadline": d(dl)}
        td = "".join(f"- [{'x' if i < done else ' '}] {t} 📅 {d(start + 12 * (i + 1))}\n" for i, t in enumerate(todos))
        manus = {"Introduction": "Habitat fragmentation turns continuous populations into networks of patches. Whether such a network persists depends on dispersal between the patches.\n",
                 "Methods": "We surveyed 48 meadow patches twice a year and fitted a stochastic patch occupancy model.\n"}.get(name, "")
        write(f"{tdir}/Sections/{name}.md", fm(meta) + f"# {name}\n\n## To dos\n\n{td}\n## Notes\n\n\n## Manuscript\n\n{manus}")
    # an Obsidian vault (deploy.py checks for .obsidian), settings, current semester
    write(".obsidian/app.json", "{}\n")
    write("_meta/kv-config.json", json.dumps({
        "name": "Alex", "author": "Alex Example", "pronouns": "they/them",
        "student": {"studies": "B.Sc. Biology, M.Sc. Ecology", "field": "ecology", "thesis": "metapopulation persistence", "angle": ""},
        "degreeLabels": {"B.Sc.": "B.Sc. Biology", "M.Sc.": "M.Sc. Ecology"}, "degreeOrder": [MSC, BSC],
        "categories": [
            {"name": "Ecology", "courses": ["Introduction to Ecology", "Community Ecology", "Population Ecology", "Conservation Biology"]},
            {"name": "Evolution", "courses": ["Evolutionary Biology"]},
            {"name": "Statistics", "courses": ["Biostatistics", "Statistical Modelling"]},
            {"name": "Physiology", "courses": ["Animal Physiology"]}],
        "domains": {}, "stopwords": [], "onboarded": True}, indent=2))
    write("_meta/dashboard/current.json", json.dumps({
        "degree": MSC, "semesterFolder": "Semester 3 (WS 2026-27)", "semester": "2026-WS", "semester_no": 3, "language": "en",
        "label": "Semester 3 (WS 2026-27)", "start": d(-45), "end": d(45), "thesis": {"folder": tdir, "on": False}}, indent=2))
    # every processed lecture's card pack is already opened: the tour's /process brings the first new one
    opened = [f"Degrees/{COURSES[c][0]}/{COURSES[c][1]}/{c}/{lecture_name(c, n, t)}.md" for c, n, t, _a, pr, _t in LECTURES if pr]
    write("_meta/dashboard/packs.json", json.dumps({"opened": opened, "seeded": d(-60)}, indent=1))
    print(f"demo vault written to {OUT}")


if __name__ == "__main__":
    main()
