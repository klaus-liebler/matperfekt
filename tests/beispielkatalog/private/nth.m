function v = nth(k, n, f, varargin)
% k-te von n Ausgaben einer Funktion (n zählt, weil z. B. [Q,R] = qr(A) anders rechnet als R = qr(A))
out = cell(1, n);
[out{:}] = f(varargin{:});
v = out{k};
end
