# Pixel Dust

**ODE vs SDE sampling, on any picture.**
An image becomes a 2D probability density. Tens of thousands of particles start as Gaussian noise and flow into the picture, side by side under the probability-flow ODE and the reverse SDE. The score is exact (no neural network), so every difference you see comes from the sampler.

Course project · Mathematical Principles of Diffusion Models (Fall 2026).

## Mathematical background

**Data.** Pixel mass (alpha, or brightness for photos) defines $p_0$ on $[-1,1]^2$, lightly smoothed by a Gaussian of width $s_0=0.012$.

**Forward process (VP, cosine).** $x_t=\alpha_t x_0+\sigma_t\epsilon$, $\alpha_t=\cos(\pi t/2)$, $\sigma_t=\sin(\pi t/2)$.

**Exact score via Tweedie.** $p_t$ is $p_0$ scaled by $\alpha_t$ and blurred by $\sigma_t$, so on a grid

$$\hat x_0(x)=\mathbb E[x_0\mid x_t=x]=\frac{(G_{\sigma_t}*y\,p_0^{\alpha_t})(x)}{(G_{\sigma_t}*p_0^{\alpha_t})(x)},\qquad \nabla\log p_t(x)=\frac{\alpha_t\hat x_0(x)-x}{\sigma_t^2},$$

where $p_0^{\alpha_t}$ is $p_0$ pushed forward by $y\mapsto\alpha_t y$ (bilinear splatting) and $G_{\sigma}$ is a Gaussian blur (three box passes).

**Sampler (DDIM family).** With $\hat\epsilon=(x_t-\alpha_t\hat x_0)/\sigma_t$,

$$x_s=\alpha_s\hat x_0+\sqrt{\sigma_s^2-c^2}\,\hat\epsilon+c\,z,\qquad c=\eta\,\sigma_s\sqrt{1-\frac{\alpha_t^2\sigma_s^2}{\alpha_s^2\sigma_t^2}}.$$

$\eta=0$ is the deterministic probability-flow ODE (DDIM); $\eta=1$ is the reverse SDE (DDPM ancestral step). Both have the same marginals $p_t$.

**Why a wrong start matters only for the ODE.**
- The ODE is an invertible map $T$ from noise to data. If the start is $q$ instead of $\mathcal N(0,I)$, the output is $T_\#q$, and invertible maps preserve divergences: $\mathrm{KL}(T_\#q\,\|\,T_\#\mathcal N)=\mathrm{KL}(q\,\|\,\mathcal N)$. The error is carried all the way to the picture.
- The SDE is a Markov chain that injects fresh noise. By the data-processing inequality the divergence cannot grow, and the noise makes it shrink: the sampler forgets the error in its state.
- The SDE does not fix an error in the score itself; it only forgets errors in the state (start, earlier steps).

## How to use

- **Pick a target**: an emoji, type text in `Aa`, upload a picture with `＋`, or drop an image on a panel. The left panel always shows the target $p_0$.
- **▶ / slider**: play noise → picture. Particles are colored by their starting noise position (hue = angle, brightness = radius).
- **steps**: 2 to 100 sampler steps for both panels.
- **start noise**: shift the center or change the spread of the starting noise. **reset** returns to $\mathcal N(0,I)$.
- **Click a panel**: new noise.

## What to look for

1. **Same picture, different paths.** From $\mathcal N(0,I)$ both panels end on the target. The ODE keeps the color map of the noise smooth (neighbors stay neighbors); the SDE scrambles it.
2. **A wrong start.** Shift or squeeze the noise. The ODE output slides and distorts; the SDE output still matches the target.

Measured with `node test/init.mjs` (ring + dot image, 20,000 particles, 50 steps; sliced Wasserstein-1 to a reference sample, sampling floor ≈ 0.006):

| start noise | ODE | SDE |
|---|---|---|
| $\mathcal N(0, I)$ | 0.007 | 0.004 |
| shift 1 | 0.247 | 0.004 |
| shift 2 | 0.401 | 0.004 |
| spread 0.5 | 0.097 | 0.004 |
| spread 2 | 0.040 | 0.004 |
| shift 1.5, spread 0.6 | 0.426 | 0.004 |

The SDE recovers almost perfectly here partly because $\alpha_t\approx0$ near $t=1$: its first steps nearly resample the noise. With a learned model the recovery is real but less complete.

## Implementation

- `js/core.js`: data from image, grid Tweedie denoiser (splat + blur), DDIM($\eta$) sampler on a uniform log-SNR grid. Used by the page and the Node tests.
- `js/worker.js`: runs ODE and SDE with the same seed in a Web Worker.
- `js/app.js`: target rendering, particle rendering into `ImageData` with additive color, controls, KaTeX equations.
- `vendor/katex`: vendored, so the page makes no third-party requests.

Grid 384² over $[-2.4,2.4]^2$, 60,000 particles per panel. One run of 25 steps takes well under a second.

Run locally: `python3 -m http.server` in this folder, then open http://localhost:8000.

## References

- Y. Song et al. *Score-Based Generative Modeling through Stochastic Differential Equations.* ICLR 2021.
- J. Song, C. Meng, S. Ermon. *Denoising Diffusion Implicit Models.* ICLR 2021.
- J. Ho, A. Jain, P. Abbeel. *Denoising Diffusion Probabilistic Models.* NeurIPS 2020.
- T. Karras, M. Aittala, T. Aila, S. Laine. *Elucidating the Design Space of Diffusion-Based Generative Models.* NeurIPS 2022.
- S. Chen et al. *Sampling is as easy as learning the score.* ICLR 2023.
- B. Efron. *Tweedie's Formula and Selection Bias.* JASA 2011.
- Course slides, Lectures 1–3 (Fall 2026).
