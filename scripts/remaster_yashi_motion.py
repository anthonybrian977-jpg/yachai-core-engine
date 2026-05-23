"""
Yashi motion remaster.

Convierte poses PNG o un GIF existente en una animacion mas fluida:
- WebP animado con mas FPS y mejor color que GIF.
- GIF fallback optimizado.
- Secuencia PNG para editar o convertir luego.
- MP4/WebM opcional si ffmpeg esta instalado.

Ejemplo CMD:
  python scripts\\yashi\\remaster_yashi_motion.py ^
    --input C:\\Users\\PC\\Downloads\\yashi_limpio.gif ^
    --output-dir public\\images\\yashi ^
    --name yashi-working ^
    --background transparent ^
    --fps 24
"""

from __future__ import annotations

import argparse
import math
import shutil
import subprocess
from pathlib import Path
from typing import Iterable

from PIL import Image, ImageFilter, ImageSequence


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Remasteriza animaciones de Yashi.")
    parser.add_argument("--input", required=True, help="GIF/WebP o carpeta con PNGs.")
    parser.add_argument("--output-dir", default="public/images/yashi")
    parser.add_argument("--name", default="yashi-remaster")
    parser.add_argument("--width", type=int, default=900)
    parser.add_argument("--height", type=int, default=1100)
    parser.add_argument("--fps", type=int, default=24)
    parser.add_argument("--hold-ms", type=int, default=650)
    parser.add_argument("--transition-ms", type=int, default=380)
    parser.add_argument("--pause-final-ms", type=int, default=900)
    parser.add_argument(
        "--background",
        choices=("transparent", "white", "soft", "dark"),
        default="transparent",
    )
    parser.add_argument(
        "--keep-source-background",
        action="store_true",
        help="No intenta convertir el fondo cuadriculado/blanco de la fuente en alpha.",
    )
    parser.add_argument("--export-png-sequence", action="store_true")
    parser.add_argument("--no-mp4", action="store_true")
    return parser.parse_args()


def load_source_frames(input_path: Path) -> list[Image.Image]:
    if input_path.is_dir():
        files = sorted(input_path.glob("yashi_*.png"))
        if not files:
            files = sorted(input_path.glob("*.png"))
        if not files:
            raise SystemExit(f"No encontre PNGs en {input_path}")
        return [Image.open(file).convert("RGBA") for file in files]

    if not input_path.exists():
        raise SystemExit(f"No existe: {input_path}")

    image = Image.open(input_path)
    frames: list[Image.Image] = []

    previous = Image.new("RGBA", image.size, (0, 0, 0, 0))
    for frame in ImageSequence.Iterator(image):
        rgba = frame.convert("RGBA")
        # PIL ya compone muchos GIFs, pero esto evita frames parciales raros.
        composed = previous.copy()
        composed.alpha_composite(rgba)
        frames.append(composed)
        previous = composed

    if not frames:
        frames = [image.convert("RGBA")]

    return frames


def alpha_bbox(image: Image.Image, padding: int = 16) -> tuple[int, int, int, int]:
    alpha = image.getchannel("A")
    bbox = alpha.getbbox()
    if not bbox:
        return (0, 0, image.width, image.height)
    left, top, right, bottom = bbox
    return (
        max(0, left - padding),
        max(0, top - padding),
        min(image.width, right + padding),
        min(image.height, bottom + padding),
    )


def looks_like_flat_background(pixel: tuple[int, int, int, int]) -> bool:
    r, g, b, a = pixel

    if a <= 8:
        return True

    brightest = max(r, g, b)
    darkest = min(r, g, b)
    saturation = brightest - darkest

    # Detecta fondos falsos de transparencia: blanco/gris muy claro y casi neutro.
    # No borra por color global; solo se aplica si el pixel esta conectado al borde.
    return darkest >= 222 and saturation <= 20


def remove_connected_flat_background(image: Image.Image) -> Image.Image:
    source = image.convert("RGBA")
    width, height = source.size
    pixels = source.load()
    visited: set[tuple[int, int]] = set()
    stack: list[tuple[int, int]] = []

    for x in range(width):
        stack.append((x, 0))
        stack.append((x, height - 1))

    for y in range(height):
        stack.append((0, y))
        stack.append((width - 1, y))

    while stack:
        x, y = stack.pop()

        if x < 0 or y < 0 or x >= width or y >= height:
            continue

        key = (x, y)

        if key in visited:
            continue

        if not looks_like_flat_background(pixels[x, y]):
            continue

        visited.add(key)
        stack.append((x + 1, y))
        stack.append((x - 1, y))
        stack.append((x, y + 1))
        stack.append((x, y - 1))

    if not visited:
        return source

    background_mask = Image.new("L", (width, height), 0)
    mask_pixels = background_mask.load()

    for x, y in visited:
        mask_pixels[x, y] = 255

    # Un borde suave evita que queden cuadritos blancos pegados al contorno.
    soft_mask = background_mask.filter(ImageFilter.GaussianBlur(0.7))
    alpha = source.getchannel("A")
    cleaned_alpha = Image.new("L", (width, height), 0)
    alpha_pixels = alpha.load()
    soft_pixels = soft_mask.load()
    cleaned_pixels = cleaned_alpha.load()

    for y in range(height):
        for x in range(width):
            cleaned_pixels[x, y] = max(
                0,
                alpha_pixels[x, y] - soft_pixels[x, y],
            )

    source.putalpha(cleaned_alpha)
    return source


def trim_and_fit(image: Image.Image, width: int, height: int) -> Image.Image:
    cropped = image.crop(alpha_bbox(image))
    cropped.thumbnail((int(width * 0.92), int(height * 0.92)), Image.LANCZOS)
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    x = (width - cropped.width) // 2
    y = (height - cropped.height) // 2
    canvas.alpha_composite(cropped, (x, y))
    return canvas


def ease_in_out(t: float) -> float:
    return 3 * t * t - 2 * t * t * t


def make_background(width: int, height: int, mode: str) -> Image.Image:
    if mode == "transparent":
        return Image.new("RGBA", (width, height), (0, 0, 0, 0))

    if mode == "white":
        return Image.new("RGBA", (width, height), (255, 255, 255, 255))

    if mode == "dark":
        base = Image.new("RGBA", (width, height), (7, 10, 18, 255))
        glow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        for radius, alpha in ((360, 70), (220, 55), (120, 45)):
            dot = Image.new("RGBA", (radius, radius), (23, 255, 123, alpha))
            mask = Image.new("L", (radius, radius), 0)
            mask.paste(255, (0, 0, radius, radius))
            mask = mask.filter(ImageFilter.GaussianBlur(radius / 3))
            glow.alpha_composite(dot, (width // 2 - radius // 2, height // 3 - radius // 2))
        return Image.alpha_composite(base, glow.filter(ImageFilter.GaussianBlur(22)))

    base = Image.new("RGBA", (width, height), (248, 251, 255, 255))
    glow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    for color, pos, radius in (
        ((31, 255, 128, 58), (int(width * 0.62), int(height * 0.28)), 420),
        ((107, 70, 255, 44), (int(width * 0.32), int(height * 0.75)), 360),
    ):
        dot = Image.new("RGBA", (radius, radius), color)
        mask = Image.new("L", (radius, radius), 0)
        mask.paste(255, (0, 0, radius, radius))
        mask = mask.filter(ImageFilter.GaussianBlur(radius / 3))
        dot.putalpha(mask)
        glow.alpha_composite(dot, (pos[0] - radius // 2, pos[1] - radius // 2))
    return Image.alpha_composite(base, glow)


def add_shadow(subject: Image.Image) -> Image.Image:
    alpha = subject.getchannel("A")
    shadow = Image.new("RGBA", subject.size, (0, 0, 0, 0))
    shadow_alpha = alpha.filter(ImageFilter.GaussianBlur(18)).point(lambda a: int(a * 0.22))
    shadow_layer = Image.new("RGBA", subject.size, (0, 0, 0, 255))
    shadow_layer.putalpha(shadow_alpha)
    shadow.alpha_composite(shadow_layer, (0, 18))
    return Image.alpha_composite(shadow, subject)


def transform_subject(subject: Image.Image, frame_index: int, fps: int) -> Image.Image:
    phase = frame_index / max(1, fps)
    scale = 1.0 + 0.006 * math.sin(phase * math.tau / 2.8)
    offset_y = int(5 * math.sin(phase * math.tau / 2.2))
    offset_x = int(2 * math.sin(phase * math.tau / 3.3))

    width, height = subject.size
    scaled = subject.resize((int(width * scale), int(height * scale)), Image.LANCZOS)
    canvas = Image.new("RGBA", subject.size, (0, 0, 0, 0))
    x = (width - scaled.width) // 2 + offset_x
    y = (height - scaled.height) // 2 + offset_y
    canvas.alpha_composite(scaled, (x, y))
    return canvas


def build_motion_frames(
    source_frames: list[Image.Image],
    width: int,
    height: int,
    fps: int,
    hold_ms: int,
    transition_ms: int,
    pause_final_ms: int,
    background: str,
) -> list[Image.Image]:
    normalized = [trim_and_fit(frame, width, height) for frame in source_frames]
    bg = make_background(width, height, background)
    out: list[Image.Image] = []

    hold_count = max(1, round(fps * hold_ms / 1000))
    transition_count = max(1, round(fps * transition_ms / 1000))
    final_pause_count = max(1, round(fps * pause_final_ms / 1000))

    def render(subject: Image.Image) -> None:
        moved = transform_subject(subject, len(out), fps)
        with_shadow = add_shadow(moved) if background != "transparent" else moved
        frame = bg.copy()
        frame.alpha_composite(with_shadow)
        out.append(frame)

    for index, frame in enumerate(normalized):
        pause = final_pause_count if index == len(normalized) - 1 else hold_count
        for _ in range(pause):
            render(frame)

        if index < len(normalized) - 1:
            nxt = normalized[index + 1]
            for step in range(1, transition_count + 1):
                t = ease_in_out(step / (transition_count + 1))
                render(Image.blend(frame, nxt, t))

    return out


def save_webp(frames: list[Image.Image], output: Path, fps: int) -> None:
    duration = round(1000 / fps)
    frames[0].save(
        output,
        save_all=True,
        append_images=frames[1:],
        duration=duration,
        loop=0,
        lossless=False,
        quality=88,
        method=6,
    )


def save_gif(frames: list[Image.Image], output: Path, fps: int) -> None:
    duration = round(1000 / fps)
    paletted = []

    for frame in frames:
        # 1. Extraemos el canal Alfa real del frame animado
        alpha = frame.getchannel("A")

        # 2. Creamos una máscara binaria: si el pixel es transparente, va a la paleta invisible
        mask = Image.eval(alpha, lambda a: 255 if a <= 128 else 0)

        # 3. Convertimos a RGB y luego a Paleta indexada adaptativa guardando espacio (255 colores)
        indexed_frame = frame.convert("RGB").convert(
            "P",
            palette=Image.ADAPTIVE,
            colors=255,
            dither=Image.FLOYDSTEINBERG,
        )

        # 4. Inyectamos la máscara de transparencia en el índice 255
        indexed_frame.paste(255, mask)
        paletted.append(indexed_frame)

    # 5. Guardamos el GIF indicándole a la web que el color 255 es transparente
    paletted[0].save(
        output,
        save_all=True,
        append_images=paletted[1:],
        duration=duration,
        loop=0,
        transparency=255,  # CRÍTICO: Elimina el fondo negro en el navegador
        disposal=2,        # CRÍTICO: Limpia los residuos de movimiento de Yashi
        optimize=True,
    )


def save_png_sequence(frames: Iterable[Image.Image], folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for index, frame in enumerate(frames):
        frame.save(folder / f"frame_{index:04d}.png")


def try_ffmpeg(sequence_dir: Path, output_base: Path, fps: int) -> None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        print("ffmpeg no esta instalado; se omite MP4/WebM.")
        return

    input_pattern = str(sequence_dir / "frame_%04d.png")
    mp4 = output_base.with_suffix(".mp4")
    webm = output_base.with_suffix(".webm")

    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-framerate",
            str(fps),
            "-i",
            input_pattern,
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(mp4),
        ],
        check=True,
    )
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-framerate",
            str(fps),
            "-i",
            input_pattern,
            "-c:v",
            "libvpx-vp9",
            "-pix_fmt",
            "yuva420p",
            str(webm),
        ],
        check=False,
    )


def main() -> None:
    args = parse_args()
    input_path = Path(args.input)
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    source = load_source_frames(input_path)
    if not args.keep_source_background:
        source = [remove_connected_flat_background(frame) for frame in source]

    frames = build_motion_frames(
        source,
        args.width,
        args.height,
        args.fps,
        args.hold_ms,
        args.transition_ms,
        args.pause_final_ms,
        args.background,
    )

    output_base = output_dir / args.name
    webp = output_base.with_suffix(".webp")
    gif = output_base.with_suffix(".gif")
    sequence_dir = output_dir / f"{args.name}_frames"

    save_webp(frames, webp, args.fps)
    save_gif(frames, gif, args.fps)

    if args.export_png_sequence or not args.no_mp4:
        save_png_sequence(frames, sequence_dir)

    if not args.no_mp4:
        try_ffmpeg(sequence_dir, output_base, args.fps)

    print(f"Frames fuente: {len(source)}")
    print(f"Frames remaster: {len(frames)} @ {args.fps} fps")
    print(f"WebP: {webp.resolve()}")
    print(f"GIF:  {gif.resolve()}")
    if sequence_dir.exists():
        print(f"PNG frames: {sequence_dir.resolve()}")


if __name__ == "__main__":
    main()
