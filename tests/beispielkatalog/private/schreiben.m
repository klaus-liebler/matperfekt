function schreiben(datei, R)
if exist('OCTAVE_VERSION', 'builtin')
    quelle = 'Octave';
else
    quelle = 'MATLAB';
end
ctl = '';
try
    v = ver('control');
    ctl = [v(1).Name ' ' v(1).Version];
catch
end
fid = fopen(datei, 'w', 'n', 'UTF-8');
if fid < 0, error('Kann %s nicht schreiben', datei); end
fprintf(fid, '{\n  "quelle": "%s",\n  "version": "%s",\n  "toolbox": "%s",\n  "zeit": "%s",\n  "ergebnisse": [\n', ...
    quelle, esc(version), esc(ctl), datestr(now, 31));
for i = 1:size(R, 1)
    fprintf(fid, '    {"id": "%s"', R{i, 1});
    if ~isempty(R{i, 3})
        fprintf(fid, ', "fehler": "%s"', esc(R{i, 3}));
    else
        v = R{i, 2};
        fprintf(fid, ', "groesse": [%d, %d], "re": %s', size(v, 1), size(v, 2), zahlen(real(v(:))));
        if ~isreal(v)
            fprintf(fid, ', "im": %s', zahlen(imag(v(:))));
        end
    end
    if i < size(R, 1), fprintf(fid, '},\n'); else, fprintf(fid, '}\n'); end
end
fprintf(fid, '  ]\n}\n');
fclose(fid);
end
