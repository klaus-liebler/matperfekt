using System;
using System.Collections.Generic;

namespace SpiceSharp.General
{
    /// <summary>
    /// The values of a type dictionary in the order they were added, with the lookup by a more general type
    /// (interface or base class).
    /// </summary>
    /// <remarks>
    /// MatPerfekt: replaces InterfaceCache and InheritanceCache of Spice#. These enumerated the interfaces and base
    /// classes of every key with reflection (<c>Type.GetInterfaces()</c>, <c>Type.BaseType</c>). Here a requested type is
    /// matched against the stored keys with <see cref="Type.IsAssignableFrom(Type)"/>, the same test as the <c>is</c>
    /// operator, which needs no metadata about members and is safe for trimming. Results are cached until the
    /// dictionary changes.
    /// </remarks>
    /// <typeparam name="V">The value type.</typeparam>
    internal sealed class TypeIndex<V>
    {
        private readonly List<KeyValuePair<Type, V>> _entries = [];
        private readonly Dictionary<Type, V> _direct = [];
        private readonly Dictionary<Type, TypeValues<V>> _cache = [];

        public int Count => _entries.Count;

        public IEnumerable<Type> Keys => _direct.Keys;

        public IEnumerable<V> Values
        {
            get
            {
                foreach (var entry in _entries)
                    yield return entry.Value;
            }
        }

        public void Add(Type key, V value)
        {
            if (_direct.ContainsKey(key))
                throw new ArgumentException(Properties.Resources.TypeAlreadyExists.FormatString(key.FullName));
            _direct.Add(key, value);
            _entries.Add(new KeyValuePair<Type, V>(key, value));
            _cache.Clear();
        }

        public bool Remove(Type key, V value)
        {
            if (!_direct.TryGetValue(key, out var existing) || !Equals(existing, value))
                return false;
            _direct.Remove(key);
            _entries.RemoveAll(e => e.Key == key);
            _cache.Clear();
            return true;
        }

        public void Clear()
        {
            _direct.Clear();
            _entries.Clear();
            _cache.Clear();
        }

        public bool TryGetDirect(Type key, out V value) => _direct.TryGetValue(key, out value);

        public bool ContainsValue(V value)
        {
            foreach (var entry in _entries)
                if (EqualityComparer<V>.Default.Equals(entry.Value, value))
                    return true;
            return false;
        }

        /// <summary>
        /// Gets the values whose key is assignable to <paramref name="general"/> (except the key itself), in the order they were added.
        /// If <paramref name="direct"/> is set, a value added under exactly that type comes first and is marked as direct.
        /// </summary>
        public TypeValues<V> Assignable(Type general, bool direct)
        {
            if (_cache.TryGetValue(general, out var result))
                return result;
            result = new TypeValues<V>();
            if (general != typeof(object))
            {
                foreach (var entry in _entries)
                {
                    if (entry.Key != general && general.IsAssignableFrom(entry.Key))
                        result.Add(entry.Value);
                }
                if (direct && _direct.TryGetValue(general, out var value))
                    result.Add(value, true);
            }
            _cache.Add(general, result);
            return result;
        }
    }
}
