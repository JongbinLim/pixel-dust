# Pixel Dust

ODE vs SDE diffusion sampling on any picture, with the exact score.

- **Live:** https://jongbinlim.github.io/pixel-dust/
- **Code:** https://github.com/JongbinLim/pixel-dust

## Idea

An image is a 2D density $p_0$. Particles start from Gaussian noise and are sampled into the picture by the probability-flow ODE and the reverse SDE, side by side.

- Same start: both reach the picture, by different paths.
- Wrong start: the ODE keeps the error, the SDE forgets it.

## Math

$$x_t=\alpha_t x_0+\sigma_t\epsilon,\qquad \hat x_0(x)=\mathbb E[x_0\mid x_t=x]=\frac{G_{\sigma_t}*(y\,p_0^{\alpha_t})}{G_{\sigma_t}*p_0^{\alpha_t}}$$

$$x_s=\alpha_s\hat x_0+\sqrt{\sigma_s^2-c^2}\,\hat\epsilon+c\,z,\qquad \eta=0:\ \text{ODE},\quad \eta=1:\ \text{SDE}$$

The ODE is an invertible map, so it preserves the divergence of a wrong start. The SDE injects noise, so the divergence shrinks.

## Use

- Pick an emoji, type text, or upload an image.
- Play, change steps, shift or spread the starting noise.

## Implementation

- No neural network: $\hat x_0$ is computed on a 384² grid by splatting the image and blurring it (three box passes).
- Plain JavaScript in a Web Worker, 60,000 particles per panel, under a second per run.

## Result

Sliced W₁ to the target (50 steps, floor ≈ 0.006):

| start noise | ODE | SDE |
|---|---|---|
| N(0, I) | 0.007 | 0.004 |
| shift 1 | 0.247 | 0.004 |
| spread 0.5 | 0.097 | 0.004 |

## Run

```
python3 -m http.server
```

## References

- Song et al., *Score-Based Generative Modeling through SDEs*, ICLR 2021
- Song, Meng, Ermon, *DDIM*, ICLR 2021
- Ho, Jain, Abbeel, *DDPM*, NeurIPS 2020
- Karras et al., *EDM*, NeurIPS 2022
