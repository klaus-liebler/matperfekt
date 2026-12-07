# Fassung der Firmware wie beim ESP32-S3: "<Datum> <Kennung>", Kennung = die ersten 4 Byte des SHA-256 über die Quellen.
# Die App vergleicht sie mit der mitgelieferten (web/public/firmware/mega2560/<Kennung>). Steht auch in .pio/build/mega/firmware.txt.
import datetime, hashlib, os
Import("env")  # noqa: F821  (PlatformIO)

here = env.subst("$PROJECT_DIR")  # noqa: F821
files = [os.path.join(here, "platformio.ini")]
for d in ("src", os.path.join("..", "common")):
    for name in sorted(os.listdir(os.path.join(here, d))):
        if name.endswith((".c", ".cpp", ".h")) and not name.startswith("mp_"):
            files.append(os.path.join(here, d, name))
h = hashlib.sha256()
for f in files:
    h.update(open(f, "rb").read().replace(b"\r\n", b"\n"))
d = datetime.date.today()
version = f"{d.year}.{d.month}.{d.day} {h.hexdigest()[:8]}"
env.Append(CPPDEFINES=[("MT_FIRMWARE", '\\"' + version + '\\"')])  # noqa: F821
out = env.subst("$BUILD_DIR")  # noqa: F821
os.makedirs(out, exist_ok=True)
open(os.path.join(out, "firmware.txt"), "w").write(version + "\n")
print("MatPerfekt-Firmware", version)
