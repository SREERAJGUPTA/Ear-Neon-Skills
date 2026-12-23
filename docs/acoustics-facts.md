# Acoustics & Auditory Physiology Ground Truth

Healthy young human ears detect airborne vibrations from **20 Hz to 20 kHz**, converting faint pressure waves into neural spikes via three coupled physical stages: outer-ear resonance, middle-ear impedance matching, and cochlear tonotopic dispersion. All constants, formulas, and exposure thresholds below are verified against primary peer-reviewed literature, NCBI Bookshelf references, NIOSH/CDC, OSHA, WHO, and NIDCD.

---

## 1. Human Audible Range & External Auditory Canal Resonance

| Parameter | Verified Value / Formula | Notes |
|---|---|---|
| **Audible frequency range** | **20 Hz – 20 kHz** | Healthy young adults; peak sensitivity spans **2–5 kHz** (centered near **3–4 kHz**). Upper limit declines with age (presbycusis). |
| **Reference sound pressure (0 dB SPL)** | $p_0 = 20\ \mu\text{Pa} = 2.0 \times 10^{-5}\text{ Pa}$ (rms) | $L_p = 20\log_{10}(p_{\text{rms}} / p_0)\text{ dB SPL}$ |
| **Reference sound intensity (0 dB SIL)** | $I_0 = 10^{-12}\text{ W/m}^2$ ($1\text{ pW/m}^2$) | $L_I = 10\log_{10}(I / I_0)\text{ dB}$. Exact match to $p_0 = 20\ \mu\text{Pa}$ uses standard reference impedance $Z_0 = 400\text{ MKS Rayls}$ (near 37 °C air, ~402 Rayls). At 20 °C dry air ($z_{\text{air}} \approx 413\text{–}415\text{ Rayls}$), $I = p_0^2 / z_{\text{air}} \approx 9.68 \times 10^{-13}\text{ W/m}^2$ (~0.14 dB difference). |
| **External auditory canal (EAC) length ($L$)** | **~2.5 cm** (adult range **2.3–3.0 cm**, diameter ~0.7–0.8 cm) | Outer ~1/3 fibrocartilaginous, inner ~2/3 bony; closed medially by the oblique tympanic membrane, open laterally into the conchal bowl. |
| **Quarter-wave resonance** | $f_1 = \dfrac{c}{4 L_{\text{eff}}}$ (closed–open pipe fundamental) | Ideal rigid cylinder with $L = 2.5\text{ cm}$: **3432 Hz** at 20 °C ($c = 343.2\text{ m/s}$), or **3530 Hz** at 37 °C ($c \approx 353\text{ m/s}$). |
| **Measured resonant peak** | **~2.7–3.0 kHz** (broad **2–4 kHz** band; outer ear spans 2–5 kHz) | Shifted lower than ideal 3.4 kHz by open-end radiation correction ($\Delta L \approx 0.6 r \approx 2\text{–}3\text{ mm}$), concha coupling, and the oblique, compliant tympanic membrane. |
| **Outer-ear pressure gain** | **EAC alone:** ~**10–15 dB**<br>**Combined outer ear (head + pinna/concha + EAC):** ~**15–20 dB** | Secondary concha resonance near **5–6 kHz** (~10 dB). Pinna folds introduce direction-dependent notches (>4–6 kHz) supporting elevation/front–back localization. |

**Sources:** Purves et al., *Neuroscience*, 2nd ed. ([NBK11126](https://www.ncbi.nlm.nih.gov/books/NBK11126/), [NBK10924](https://www.ncbi.nlm.nih.gov/books/NBK10924/), [NBK10908](https://www.ncbi.nlm.nih.gov/books/NBK10908/)); StatPearls *External Ear Anatomy* ([NBK470359](https://www.ncbi.nlm.nih.gov/books/NBK470359/)); Shaw (1974), *J. Acoust. Soc. Am.* 56(6):1848–1861 ([PMID 4443484](https://pubmed.ncbi.nlm.nih.gov/4443484/)).

---

## 2. Middle-Ear Acoustic Impedance Matching

### Air-to-Fluid Mismatch
- **Specific acoustic impedance** ($z = \rho c$, in **MKS Rayls** $= \text{Pa}\cdot\text{s/m}$):
  - **Air (20 °C):** $z_{\text{air}} \approx \mathbf{413\text{–}415\text{ MKS Rayls}}$ (~402 Rayls at 37 °C)
  - **Cochlear fluid / water (20 °C):** $z_{\text{fluid}} \approx \mathbf{1.48 \times 10^6\text{ MKS Rayls}}$ (~$1.52 \times 10^6$ Rayls at 37 °C)
  - **Unit note:** Older texts sometimes quote **CGS Rayls** ($1\text{ MKS Rayl} = 0.1\text{ CGS Rayl}$). Always label MKS units.
- **Impedance ratio:** $z_{\text{fluid}} / z_{\text{air}} \approx \mathbf{3580\text{–}3800:1}$.
- **Without middle-ear matching (normal-incidence plane wave):**
  $$R = \left(\frac{z_2 - z_1}{z_2 + z_1}\right)^2 \approx \mathbf{99.89\%}\ (\approx 99.9\%\text{ reflected})$$
  $$T = 1 - R \approx \mathbf{0.11\%}\ (\approx 0.1\%\text{ transmitted}) \implies 10\log_{10}(T) \approx \mathbf{-29.5\text{ to }-29.8\text{ dB}}\ (\approx \mathbf{30\text{ dB loss}})$$

### Classical Transformer Amplification
| Mechanism | Verified Values | Pressure Gain |
|---|---|---|
| **Area ratio (hydraulic advantage)** | TM total area: **~65–85 mm²**<br>TM effective vibratory area ($A_{\text{eff}}$): **~55 mm²** (cited 43–55 mm²)<br>Oval window / stapes footplate ($A_{\text{ow}}$): **~3.2 mm²** (cited 3.0–3.2 mm²) | $A_{\text{eff}} / A_{\text{ow}} = 55 / 3.2 \approx \mathbf{17.2:1}$ (commonly **~17:1**) |
| **Ossicular lever ratio** | Malleus manubrium vs. incus long process pivoting around ossicular axis | $l_{\text{malleus}} / l_{\text{incus}} \approx \mathbf{1.3:1}$ (range 1.15–1.3:1) |
| **Combined (Area × Lever)** | $(55 / 3.2) \times 1.3 = \mathbf{22.34\times}$ (or $17 \times 1.3 = \mathbf{22.1\times}$; **~22×**) | $20\log_{10}(22.1\text{–}22.34) = \mathbf{26.89\text{–}26.98\text{ dB}}$ (**~26.9 dB**) |
| **Curved-membrane (catenary) lever** | Outwardly bowed radial fibers in conical *pars tensa* (Helmholtz 1868; Tonndorf & Khanna 1970, 1972) | Up to **~2:1** (+6 dB) classically cited; partially overlaps effective-area reduction and breaks down into complex modes above ~2–3 kHz |

### Olympiad Note: Bandpass Middle-Ear Reality
- Fresh human temporal-bone measurements show the middle ear behaves as a **bandpass transformer**, not a flat gain block:
  - **Kurokawa & Goode (1995):** 23.0 dB below 1 kHz, peaking at **26.6 dB near 0.9 kHz**, rolling off at −8.6 dB/octave above 1 kHz.
  - **Aibara et al. (2001):** Peaked at **23.5 dB at 1.2 kHz**, and measured human cochlear input acoustic impedance directly as $Z_c \approx \mathbf{21.1\text{ G}\Omega}$ ($2.11 \times 10^{10}\text{ Pa}\cdot\text{s/m}^3$), giving an effective specific impedance at the $3.2\text{ mm}^2$ footplate of $z_c = Z_c A_{\text{ow}} \approx \mathbf{6.8 \times 10^4\text{ MKS Rayls}}$—over 20× lower than bulk water because the cochlea has a compliant round window and traveling-wave partition.

**Sources:** Purves et al. ([NBK11076](https://www.ncbi.nlm.nih.gov/books/NBK11076/)); StatPearls ([NBK482338](https://www.ncbi.nlm.nih.gov/books/NBK482338/), [NBK557887](https://www.ncbi.nlm.nih.gov/books/NBK557887/)); Tonndorf & Khanna (1970, [PMID 5526988](https://pubmed.ncbi.nlm.nih.gov/5526988/); 1972, [PMID 4638037](https://pubmed.ncbi.nlm.nih.gov/4638037/)); Goode et al. (1994, [PMID 8172293](https://pubmed.ncbi.nlm.nih.gov/8172293/)); Kurokawa & Goode (1995, [PMID 7567003](https://pubmed.ncbi.nlm.nih.gov/7567003/)); Aibara et al. (2001, [PMID 11223285](https://pubmed.ncbi.nlm.nih.gov/11223285/)).

---

## 3. Cochlear Basilar Membrane Tonotopy & Transduction

### Geometry & Mechanics
- **Cochlear spiral:** **2.5–2.75 turns**; basilar membrane / Organ of Corti length **~32–35 mm** (canonical Greenwood model: **$L = 35\text{ mm}$**).
- **Tonotopic mechanical gradient:**
  - **Base (near oval window):** **narrow (~0.08–0.10 mm)**, thick, taut, **~100× stiffer** → peaks for **high frequencies (~20 kHz)**.
  - **Apex (helicotrema):** **wide (~0.50 mm, ~5× wider)**, thin, compliant/flexible → peaks for **low frequencies (~20 Hz)**.
- **von Békésy traveling wave:** Every sound launches a hydrodynamic traveling wave **from base toward apex**. Velocity decreases and amplitude grows until peaking at the **characteristic frequency (CF)** site, then decays steeply apical to the peak.
- **Active cochlear amplifier:** Living **outer hair cells (OHCs)** inject cycle-by-cycle force via **prestin** somatic electromotility, sharpening frequency tuning and adding **~40–60 dB** of gain for soft sounds.

### Greenwood (1990) Frequency-Position Equation
$$f(x) = A\left(10^{a x} - k\right) \qquad \Longleftrightarrow \qquad x(f) = \frac{1}{a}\log_{10}\!\left(\frac{f}{A} + k\right)$$

- Verified human parameters: **$A = 165.4\text{ Hz}$**, **$k = 0.88$**, **$a = 2.1$** for normalized position $x \in [0, 1]$ from **apex ($x = 0$, 19.85 Hz)** to **base ($x = 1$, 20,677 Hz)**. (At $L = 35\text{ mm}$, $a_{\text{mm}} = 0.06\text{ mm}^{-1}$; above 1 kHz, spacing is ~5.0 mm/octave.)

| Frequency (Hz) | Normalized $x$ (apex → base) | Distance from Apex (mm) | Distance from Base (mm) |
|---:|---:|---:|---:|
| 20 | 0.0002 | 0.01 | 34.99 |
| 125 | 0.1018 | 3.56 | 31.44 |
| 250 | 0.1803 | 6.31 | 28.69 |
| 500 | 0.2816 | 9.86 | 25.14 |
| 1,000 | 0.4002 | 14.01 | 20.99 |
| 2,000 | 0.5300 | 18.55 | 16.45 |
| **4,000** | **0.6662** | **23.32** | **11.68** *(classic NIHL notch)* |
| 8,000 | 0.8059 | 28.21 | 6.79 |
| 16,000 | 0.9474 | 33.16 | 1.84 |
| 20,000 | 0.9932 | 34.76 | 0.24 |

### Hair Cell Transduction & CN VIII
- **Inner Hair Cells (IHCs):** **~3,500** in a single row; primary sensory transducers innervated by **~90–95%** of Type I spiral ganglion afferents (cochlear branch of **CN VIII**).
- **Outer Hair Cells (OHCs):** **~12,000** in three rows; prestin-powered cochlear amplifier receiving dense efferent feedback.
- **Mechanoelectrical transduction:** Basilar-to-tectorial membrane shear deflects stereocilia → pulls extracellular **tip links** → opens mechanosensitive channels → **$\text{K}^+$ influx** driven by **~+80 mV endocochlear potential** → depolarization → $\text{Ca}^{2+}$-triggered **glutamate** release at **ribbon synapses**.

**Sources:** Greenwood (1990), *J. Acoust. Soc. Am.* 87(6):2592–2605 ([PMID 2373794](https://pubmed.ncbi.nlm.nih.gov/2373794/)); Oxenham (2018, [PMC5819010](https://pmc.ncbi.nlm.nih.gov/articles/PMC5819010/)); Dallos et al. (2006, [PMC1995634](https://pmc.ncbi.nlm.nih.gov/articles/PMC1995634/)); Dhanasingh (2019, [PMC6617526](https://pmc.ncbi.nlm.nih.gov/articles/PMC6617526/)); Purves et al. ([NBK11122](https://www.ncbi.nlm.nih.gov/books/NBK11122/)).

---

## 4. Eustachian Tube Pressure Equalization Mechanics

- **Anatomy:** Connects the anterior tympanic cavity (middle ear) to the lateral nasopharynx. Adult length **~35–38 mm (~36 mm)**, lumen **~2–3 mm**; **posterolateral bony third** (~1/3) + **anteromedial fibrocartilaginous two-thirds** (~2/3).
- **Opening mechanism:** Passively **closed at rest** to block nasopharyngeal pathogens and autophony. Opens transiently during **swallowing, yawning, chewing**, or active autoinflation primarily via the **tensor veli palatini** muscle (innervated by CN V3).
- **Acoustic compliance physics:** Tympanic membrane compliance $C_a = \Delta V / \Delta P$ (inverse of stiffness $K$) peaks when static pressure is equal on both sides ($\Delta P_{\text{static}} = 0\text{ daPa}$, Type A tympanogram). Any pressure mismatch bows and pre-tensions the *pars tensa*, raising mechanical stiffness $K$ and stiffness-controlled impedance $|Z_m| \approx K / \omega$, increasing sound reflection—especially at low and mid frequencies (<1–2 kHz).
- **Clinical consequence:** Continuous gas absorption by middle-ear mucosa or rapid barometric descent creates negative middle-ear pressure → retraction, "tubal locking," muffled conductive hearing loss, barotrauma, or fluid transudation (*otitis media with effusion*).

**Sources:** StatPearls *Eustachian Tube Physiology and Dysfunction* ([NBK555908](https://www.ncbi.nlm.nih.gov/books/NBK555908/)); StatPearls *Middle Ear Anatomy and Physiology* ([NBK482338](https://www.ncbi.nlm.nih.gov/books/NBK482338/)).

---

## 5. Safe Decibel Exposure Thresholds & Hearing Loss Mechanics

### NIOSH REL (3-dB Equal-Energy Exchange Rate) vs. OSHA PEL (5-dB ER)
- **NIOSH formula (Pub 98-126):** $T_{\text{min}} = \dfrac{480}{2^{(L - 85)/3}}$ (every +3 dB doubles intensity and halves safe time; **140 dB peak SPL** ceiling).
- **OSHA legal rule (29 CFR 1910.95):** **90 dBA for 8 h**, **5-dB exchange rate** (85 dBA action level; 115 dBA continuous ceiling). Reflects feasibility compromises rather than the physical equal-energy law.

| Level $L$ (dBA) | NIOSH Max Daily Duration (3-dB ER) | OSHA PEL Duration (5-dB ER) |
|---:|---|---|
| **85** | **8 hours** (480 min) | *Action Level* |
| **88** | **4 hours** (240 min) | Below PEL |
| **91** | **2 hours** (120 min) | ~6 hr 58 min |
| **94** | **1 hour** (60 min) | ~4 hr 36 min |
| **97** | **30 minutes** | ~3 hr 2 min |
| **100** | **15 minutes** | 2 hours *(8× longer than NIOSH)* |
| **103** | **7.5 minutes** (450 s) | ~1 hr 19 min |
| **106** | **3.75 minutes** (225 s) | ~52 min |
| **109** | **1.88 minutes** (~1 min 53 s) | ~34.5 min |
| **112** | **56 seconds** (0.94 min) | ~22.8 min |
| **115** | **28 seconds** (0.47 min) | 15 minutes *(ceiling)* |
| **120** | **~9 seconds** (0.15 min; **pain / immediate injury risk**) | Not permitted |

### WHO Safe Listening & Baseline Thresholds
- **NIDCD safe baseline:** **≤ 70 dBA** generally unlikely to cause hearing loss even with prolonged exposure.
- **WHO–ITU H.870 (2019) weekly allowance (3-dB ER):**
  - **Adults:** **80 dB for 40 h/wk** (e.g., 83 dB = 20 h/wk, 86 dB = 10 h/wk, 92 dB = 2.5 h/wk, 98 dB = 38 min/wk, 100 dB ≈ 23.6 min/wk).
  - **Children / Sensitive mode:** **75 dB for 40 h/wk** (e.g., 83 dB ≈ 6.5 h/wk, 86 dB ≈ 3.25 h/wk, 92 dB ≈ 45 min/wk, 98 dB ≈ 12 min/wk).
- **WHO 2022 venue limit:** Mean **100 dB $L_{\text{Aeq,15min}}$** at entertainment venues.
- **Threshold of pain / acute trauma:** **~120 dB SPL** (range 120–140 dB SPL; impulse peak limit 130–140 dB adults, 100–120 dB children).

### Conductive vs. High-Frequency Sensorineural Hearing Loss
| Feature | Conductive Hearing Loss | High-Frequency Sensorineural Hearing Loss (SNHL) |
|---|---|---|
| **Site & Physics** | Outer/middle ear: impaired mechanical acoustic-to-hydraulic energy transfer before the cochlea | Cochlea / CN VIII: permanent loss of non-regenerating hair cells, prestin amplifier, or synapses |
| **Representative Causes** | Cerumen impaction, otitis media with effusion (mass/stiffness loading), TM perforation (reduced effective area), otosclerosis (stapes fixation), ossicular discontinuity | **Presbycusis** (cumulative basal OHC/stria degeneration), **NIHL** (stereocilia tip-link rupture, $\text{Ca}^{2+}$ overload, ROS oxidative stress) |
| **Audiometric Pattern** | **Air–bone gap > 10 dB** (normal bone conduction, elevated air conduction); max pure conductive loss **~60 dB HL** | Equal elevation of air and bone conduction (ABG ≤ 10 dB); down-sloping high-freq loss or classic **4 kHz notch** |
| **Why the 4 kHz Notch?** | — | ~2.7–3 kHz EAC quarter-wave resonance (+10–15 dB) + high-SPL **half-octave basalward shift** concentrates peak mechanical stress near **4 kHz** (~11.7 mm from oval window) |
| **Perceptual Effect** | Sound attenuated; speech clarity stays intact once sufficiently amplified | Loss of cochlear amplifier (+40–60 dB threshold shift), **broadened tuning**, **loudness recruitment**, poor speech-in-noise clarity. Moderate noise can also cause **cochlear ribbon synaptopathy** ("hidden hearing loss," Kujawa & Liberman 2009) even when audiograms look normal. |

**Sources:** NIOSH Pub 98-126 ([CDC/NIOSH](https://www.cdc.gov/niosh/docs/98-126/)); Themann et al. (2023, [PMC10562059](https://pmc.ncbi.nlm.nih.gov/articles/PMC10562059/)); OSHA 29 CFR 1910.95 ([OSHA](https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.95)); Dillard et al. / WHO (2024, [PMC11816424](https://pmc.ncbi.nlm.nih.gov/articles/PMC11816424/)); [WHO Making Listening Safe](https://www.who.int/activities/making-listening-safe); [NIDCD NIHL](https://www.nidcd.nih.gov/health/noise-induced-hearing-loss); StatPearls ([NBK580555](https://www.ncbi.nlm.nih.gov/books/NBK580555/), [NBK540992](https://www.ncbi.nlm.nih.gov/books/NBK540992/)); Kujawa & Liberman (2009, [PMC2812055](https://pmc.ncbi.nlm.nih.gov/articles/PMC2812055/)); CODEPEH (2026, [PMC13827244](https://pmc.ncbi.nlm.nih.gov/articles/PMC13827244/)).

---

## 6. Unresolved / Textbook Discrepancies

- **MKS vs. CGS Rayls:** Older physiology texts sometimes list air as ~41.5 and water as ~$1.48 \times 10^5$ CGS Rayls (10× smaller than MKS values ~415 and ~$1.48 \times 10^6\text{ Pa}\cdot\text{s/m}$).
- **TM total vs. effective area:** Total TM area is ~65–85 mm², whereas the classical *pars tensa* effective vibratory area used for the ~17:1 ratio is ~55 mm².
- **WHO daily vs. weekly standards:** Older *Make Listening Safe* (2015) tables mirror NIOSH daily limits (85 dB/8 h, 100 dB/15 min), while WHO–ITU H.870 (2019) tightens recreational personal audio to **80 dB / 40 h/wk** (adults) and **75 dB / 40 h/wk** (children).
- **Cochlear duct length:** Histology/CT distinguishes **Organ of Corti / basilar membrane length** (~32–35 mm; Greenwood canonical $L = 35\text{ mm}$) from outer **bony lateral wall length** (~37–40 mm).
