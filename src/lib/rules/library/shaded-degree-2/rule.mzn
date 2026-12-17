predicate shaded_degree_2(array[int,int] of var bool: shaded) =
    forall(r in 1..rows, c in 1..cols)(
        shaded[r,c] -> (
            sum(dr in -1..1, dc in -1..1
                where abs(dr) + abs(dc) = 1 /\ r+dr in 1..rows /\ c+dc in 1..cols)(
                bool2int(shaded[r+dr,c+dc])
            ) = 2
        )
    );
